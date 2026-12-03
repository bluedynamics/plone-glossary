import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tarball } from './fixtures.mjs';
import { readTarball } from './tarball.mjs';
import { expectedFiles, tarballName } from './check-tarball.mjs';
import { PACK_ARGS, absolutePath, pack, toolEnv } from './pack.mjs';
import { VOLTO_URL } from './volto.mjs';
import {
  gitConfigTrap,
  plantBins,
  plantTraps,
  trapManifest,
} from './traps.mjs';
import {
  COREPACK_SETTINGS,
  PACK_CODE_FIELDS,
  PACK_CODE_FILES,
  PACK_INPUTS,
  PACK_JOB,
  UsageError,
  evaluateRuns,
  evaluateStaged,
  format,
  packReach,
  parseArguments,
  previousRelease,
  readProvenance,
  run,
  verifyStaged,
} from './verify-staged.mjs';

// git with its own defaults, for the fixture and for the command under test,
// so the user's configuration (signed commits, another default branch) does
// not change the result.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();

const STAGE = '0f2c7a54-3b1e-4c8d-9a6f-1e2d3c4b5a69';
const GITHUB = 'git@github.com:bluedynamics/plone-glossary.git';
const REPOSITORY = 'https://github.com/bluedynamics/plone-glossary';
const VOLTO = '19.8.2';
const SLSA = 'https://slsa.dev/provenance/v1';
const ATTESTATIONS = 'https://registry.npmjs.org/-/npm/v1/attestations/';
const GIT_OPTIONS = [
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '--no-replace-objects',
  '--no-optional-locks',
];

function write(root, path, content) {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), content);
}

function commitAll(repository, message) {
  git(repository, 'add', '--all');
  git(repository, 'commit', '--quiet', '-m', message);
  return git(repository, 'rev-parse', 'HEAD');
}

function release(repository, version, files = {}) {
  for (const [path, content] of Object.entries({
    'package.json': JSON.stringify({
      name: 'dev',
      version,
      pnpm: { overrides: { a: '1.0.0', b: '2.0.0' } },
    }),
    'packages/plone-glossary/package.json': JSON.stringify({
      name: '@bluedynamics/plone-glossary',
      version,
      files: ['src', '!src/**/*.test.js'],
      scripts: {
        prepack: 'cp ../../README.md ../../LICENSE ./',
        postpack: 'rm -f README.md LICENSE',
      },
    }),
    ...files,
  })) {
    write(repository, path, content);
  }
  const commit = commitAll(repository, `Release ${version}`);
  git(repository, 'tag', '-a', '-m', version, version);
  return commit;
}

// A tarball as a pack of `version` writes it.
const packOf = (version, readme = 'The readme.\n') =>
  tarball([
    [
      'package/package.json',
      JSON.stringify({ name: '@bluedynamics/plone-glossary', version }),
    ],
    ['package/README.md', readme],
  ]);

const sha1 = (bytes) => createHash('sha1').update(bytes).digest('hex');
const integrityOf = (version) =>
  `sha512-${createHash('sha512').update(version).digest('base64')}`;

/** The attestations that the registry serves for a version with provenance. */
function attestationsOf(version, commit, changes = {}) {
  const {
    repository = REPOSITORY,
    path = '.github/workflows/release.yml',
    ref = `refs/tags/${version}`,
    digest = Buffer.from(integrityOf(version).slice(7), 'base64').toString(
      'hex',
    ),
    name = `pkg:npm/%40bluedynamics/plone-glossary@${version}`,
  } = changes;
  const statement = {
    _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name, digest: { sha512: digest } }],
    predicateType: SLSA,
    predicate: {
      buildDefinition: {
        externalParameters: { workflow: { ref, repository, path } },
        resolvedDependencies: [
          { uri: `git+${repository}@${ref}`, digest: { gitCommit: commit } },
        ],
      },
    },
  };
  const envelope = (payload) => ({
    bundle: {
      dsseEnvelope: {
        payloadType: 'application/vnd.in-toto+json',
        payload: Buffer.from(JSON.stringify(payload)).toString('base64'),
      },
    },
  });
  return {
    attestations: [
      {
        predicateType:
          'https://github.com/npm/attestation/tree/main/specs/publish/v0.1',
        ...envelope({ subject: statement.subject }),
      },
      { predicateType: SLSA, ...envelope(statement) },
    ],
  };
}

// The git subcommand of an argument list, after git's own options.
function subcommand(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '-c' || args[index] === '-C') {
      index += 1;
    } else if (!args[index].startsWith('-')) {
      return args[index];
    }
  }
  return undefined;
}

describe('verify-staged', () => {
  let root;
  let origin;
  let volto;
  const commits = {};

  // Volto, at the tag that mrs.developer.json pins. origin's main: alpha.1
  // without release scripts; two commits that add them and change them;
  // alpha.2, the first release through the workflow; alpha.3 with a changed
  // release script. Beside main: alpha.4 on a side branch, a commit with
  // alpha.2's files that is not on main, and a writer's tag 1.0.0-alpha.2.1,
  // never released, on a commit with the pack inputs of alpha.3.
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'verify-staged-test-'));
    volto = join(root, 'volto');
    git(root, 'init', '--quiet', '--initial-branch=main', volto);
    write(
      volto,
      'packages/volto/package.json',
      JSON.stringify({ name: '@plone/volto', version: VOLTO }),
    );
    commitAll(volto, 'Volto');
    git(volto, 'tag', '-a', '-m', VOLTO, VOLTO);
    origin = join(root, 'origin');
    git(root, 'init', '--quiet', '--initial-branch=main', origin);
    mkdirSync(join(origin, 'packages', 'plone-glossary'), { recursive: true });
    commits.alpha1 = release(origin, '1.0.0-alpha.1', {
      '.gitignore': '/core\nnode_modules\n',
      'README.md': 'The readme.\n',
      LICENSE: 'The license.\n',
      'mrs.developer.json': JSON.stringify({
        core: { tag: VOLTO, https: VOLTO_URL },
      }),
      'packages/plone-glossary/src/index.js': 'export default 1;\n',
    });
    write(origin, 'scripts/release/check.mjs', '// zero\n');
    write(origin, '.github/workflows/release.yml', 'name: Release\n');
    commits.earlier = commitAll(origin, 'Add the release workflow');
    write(origin, 'scripts/release/check.mjs', '// one\n');
    commits.reviewed = commitAll(origin, 'Change a release script');
    commits.alpha2 = release(origin, '1.0.0-alpha.2');
    commits.alpha3 = release(origin, '1.0.0-alpha.3', {
      'scripts/release/check.mjs': '// two\n',
    });
    git(origin, 'switch', '--quiet', '--create', 'side');
    commits.alpha4 = release(origin, '1.0.0-alpha.4');
    git(origin, 'switch', '--quiet', '--create', 'unmerged', '1.0.0-alpha.2');
    write(origin, 'NOTES.md', 'Not merged.\n');
    commits.unmerged = commitAll(origin, 'Not merged');
    git(origin, 'switch', '--quiet', '--create', 'writer', '1.0.0-alpha.3');
    write(origin, 'NOTES.md', 'A writer was here.\n');
    commits.writer = commitAll(origin, 'Writer');
    git(origin, 'tag', '-a', '-m', 'x', '1.0.0-alpha.2.1');
    git(origin, 'switch', '--quiet', 'main');
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  let clones = 0;
  /** The release scripts of a separate clone of `from` (origin) at `ref`. */
  function toolsAt(ref, { from = origin } = {}) {
    clones += 1;
    const directory = join(root, `clone-${clones}`);
    git(root, 'clone', '--quiet', from, directory);
    git(directory, 'checkout', '--quiet', '--detach', ref);
    return join(directory, 'scripts', 'release');
  }

  /**
   * Runs git for real, except `git remote get-url`, which answers with
   * GitHub's address while origin is the fixture, and what `world.git`
   * answers. gh, npm, corepack's pnpm, and the registry's attestations are
   * fakes that answer from `world`; any other command fails the test.
   */
  function fakeExec(world) {
    const calls = [];
    const fetched = [];
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    const exec = async (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd, env: options.env });
      const line = [command, ...args].join(' ');
      if (command === 'git') {
        const answer = await world.git?.(subcommand(args), args, options);
        if (answer) return answer;
        if (subcommand(args) === 'remote') return ok(`${world.origin}\n`);
        return run(command, args, options);
      }
      if (line.startsWith('gh run list ')) {
        return world.gh ?? ok(JSON.stringify(world.runs));
      }
      const dist =
        /^npm view @bluedynamics\/plone-glossary@(\S+) dist --json /.exec(line);
      if (dist) {
        return world.distText ?? ok(JSON.stringify(world.dist(dist[1])));
      }
      if (line.startsWith('npm view @bluedynamics/plone-glossary versions ')) {
        return world.view ?? ok(JSON.stringify(world.registry()));
      }
      if (line.startsWith('npm stage list ')) {
        return world.stageList ?? ok(JSON.stringify(world.staged));
      }
      if (line.startsWith('npm stage download ')) {
        world.downloadFolder = options.cwd;
        if (world.download) {
          return world.download(options.cwd, args[2]);
        }
        writeFileSync(
          join(
            options.cwd,
            `bluedynamics-plone-glossary-${world.version}-${args[2]}.tgz`,
          ),
          world.stagedTarball,
        );
        return ok();
      }
      // corepack and pnpm themselves, with the corepack home of the user
      // instead of a new one, so that the test needs no download.
      if (command === 'corepack' && world.realCorepack) {
        const answer = await run(command, args, {
          ...options,
          env: { ...options.env, COREPACK_HOME: world.realCorepack },
        });
        if (args[1] === 'install') {
          world.checkout = options.cwd;
          world.install?.(options.cwd, world);
        }
        return answer;
      }
      if (line.startsWith('corepack pnpm install ')) {
        world.checkout = options.cwd;
        return world.install?.(options.cwd, world) ?? ok();
      }
      if (
        command === 'corepack' &&
        args[0] === 'pnpm' &&
        args.includes('pack')
      ) {
        if (world.packAnswer) return world.packAnswer;
        const dirAt = args.indexOf('--dir');
        const packageDir =
          dirAt === -1 ? options.cwd : join(options.cwd, args[dirAt + 1]);
        const destination = args[args.indexOf('--pack-destination') + 1];
        // As pnpm: unless scripts are off, it runs prepack and postpack
        // through a shell that it looks up in a PATH that starts with
        // node_modules/.bin.
        const scripts = args.includes('--config.ignore-scripts=true')
          ? {}
          : JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'))
              .scripts ?? {};
        const script = (name) =>
          scripts[name] &&
          execFileSync('sh', ['-c', scripts[name]], {
            cwd: packageDir,
            env: {
              ...options.env,
              PATH: `${join(packageDir, 'node_modules', '.bin')}:${options.env.PATH}`,
            },
            stdio: 'ignore',
          });
        script('prepack');
        world.atPack = Object.fromEntries(
          ['README.md', 'LICENSE'].map((name) => {
            const path = join(packageDir, name);
            return [name, existsSync(path) ? readFileSync(path, 'utf8') : null];
          }),
        );
        writeFileSync(
          join(destination, `bluedynamics-plone-glossary-${world.version}.tgz`),
          world.localTarball,
        );
        world.afterPack?.(packageDir, world);
        script('postpack');
        return ok();
      }
      throw new Error(`An unexpected command: ${line}`);
    };
    const fetchJson = async (url) => {
      fetched.push(url);
      return world.fetchJson(url);
    };
    return { exec, calls, fetchJson, fetched };
  }

  /**
   * The registry, GitHub, and the tarballs of a release of `version`.
   * `published` maps each version on the registry to the commit that its
   * provenance names, or null for a version published by hand.
   */
  function worldOf(version, tagCommit, changes = {}) {
    const world = {
      version,
      origin: GITHUB,
      published: {
        '1.0.0-alpha.0': null,
        '1.0.0-alpha.1': null,
        '1.0.0-alpha.2': commits.alpha2,
      },
      provenance: {},
      runs: [
        {
          event: 'push',
          headBranch: version,
          headSha: tagCommit,
          conclusion: 'success',
          status: 'completed',
          url: 'https://github.com/bluedynamics/plone-glossary/actions/runs/1',
        },
      ],
      stagedTarball: packOf(version),
      localTarball: packOf(version),
      ...changes,
    };
    world.registry = () => {
      const versions = ['0.0.0-stage', ...Object.keys(world.published)];
      return { versions, 'dist-tags': { latest: versions.at(-1) } };
    };
    world.dist = (published) => ({
      integrity: integrityOf(published),
      ...(world.published[published]
        ? {
            attestations: {
              url: `${ATTESTATIONS}@bluedynamics%2fplone-glossary@${published}`,
              provenance: { predicateType: SLSA },
            },
          }
        : {}),
    });
    world.fetchJson ??= (url) => {
      const published = url.slice(url.lastIndexOf('@') + 1);
      return attestationsOf(
        published,
        world.published[published],
        world.provenance,
      );
    };
    world.staged ??= [
      {
        id: STAGE,
        packageName: '@bluedynamics/plone-glossary',
        version,
        tag: 'latest',
        shasum: sha1(world.stagedTarball),
      },
    ];
    return world;
  }

  /** Runs the command for alpha.3, or as `options` say. */
  async function verify(options = {}) {
    const version = options.version ?? '1.0.0-alpha.3';
    const tagCommit = options.tagCommit ?? commits[`alpha${version.at(-1)}`];
    const tools = options.tools ?? toolsAt(commits.alpha2);
    const world = worldOf(version, tagCommit, options.world);
    world.tools = tools;
    const { exec, calls, fetchJson, fetched } = fakeExec(world);
    const folders = [];
    const result = await verifyStaged({
      version,
      stageId: STAGE,
      commit: options.commit ?? tagCommit,
      anchor: options.anchor,
      reviewedPackCode: options.reviewedPackCode,
      toolsDir: tools,
      exec,
      fetchJson,
      // A test fetches the fixture's Volto, unless it asks for the real
      // address with null.
      ...(options.voltoUrl === null
        ? {}
        : { voltoUrl: options.voltoUrl ?? volto }),
      makeFolder: (prefix) => {
        const folder = mkdtempSync(join(root, prefix));
        folders.push(folder);
        options.madeFolder?.(prefix, folder);
        return folder;
      },
    });
    const byCheck = (check) =>
      result.results.filter((entry) => entry.check === check);
    const statuses = Object.fromEntries(
      ['1', '2', '3', '4', '5'].map((check) => [
        check,
        byCheck(check)
          .map((entry) => entry.status)
          .join(),
      ]),
    );
    statuses.setup = byCheck('setup').map((entry) => entry.status);
    const text = format(result, { version, stageId: STAGE });
    const ran = (command, start) =>
      calls.some(
        (call) =>
          call.command === command &&
          (start === undefined || call.args.join(' ').startsWith(start)),
      );
    return {
      result,
      calls,
      fetched,
      tools,
      folders,
      statuses,
      text,
      tagCommit,
      byCheck,
      ran,
      world,
    };
  }

  /** Asserts that the command stopped in its setup with this one failure. */
  function stoppedInSetup(outcome) {
    assert.equal(outcome.result.passed, false);
    assert.equal(outcome.result.results.length, 1, outcome.text);
    assert.equal(outcome.result.results[0].status, 'fail');
    assert.equal(outcome.ran('corepack'), false);
    assert.equal(outcome.ran('npm', 'stage'), false);
    assert.equal(outcome.ran('gh'), false);
    assert.doesNotMatch(outcome.text, /^PASS/m);
  }

  describe('a staged release whose every check passes', () => {
    let outcome;
    before(async () => {
      outcome = await verify();
    });

    it('passes every check that it decides, and shows check 2 to be read', () => {
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.deepEqual(outcome.statuses, {
        setup: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass'],
        1: 'pass',
        2: 'read',
        3: 'pass',
        4: 'pass',
        5: 'pass',
      });
      assert.match(
        outcome.text,
        /^PASS {2}Setup: The previous release is 1\.0\.0-alpha\.2, the highest version below 1\.0\.0-alpha\.3 that npm lists as published\./m,
      );
      assert.match(
        outcome.text,
        new RegExp(
          `^PASS {2}Setup: npm's provenance of 1\\.0\\.0-alpha\\.2 names commit ${commits.alpha2}, .*and the tag 1\\.0\\.0-alpha\\.2 points to it\\. This commit is the anchor, and the clone of the release scripts is at it\\.`,
          'm',
        ),
      );
      assert.match(
        outcome.text,
        /^PASS {2}Setup: The release scripts that run are those of the anchor, file by file \(1 file\)\./m,
      );
      assert.match(
        outcome.text,
        new RegExp(
          `^PASS {2}Setup: The tag 1\\.0\\.0-alpha\\.3 on origin points to ${commits.alpha3}, the commit that you released\\.`,
          'm',
        ),
      );
      assert.match(
        outcome.text,
        /^PASS {2}Check 5: The staged tarball, read before any code of the commit ran, has the contents of your pack of the commit, 2 files\./m,
      );
      assert.match(
        outcome.text,
        /Every check that this command decides passed\. Check 2 is yours/,
      );
    });

    it('diffs against the anchor commit, and never passes check 2', () => {
      const [diff] = outcome.byCheck('2');
      assert.equal(diff.status, 'read');
      assert.match(
        diff.title,
        new RegExp(`changed since the anchor ${commits.alpha2};`),
      );
      assert.match(
        diff.details.join('\n'),
        /scripts\/release\/check\.mjs\s+\|\s+2 \+-/,
      );
      assert.doesNotMatch(outcome.text, /^PASS {2}Check 2/m);
    });

    it('says what check 5 ran, and which pnpm', () => {
      const details = outcome.byCheck('5')[0].details.join('\n');
      assert.match(
        details,
        /Volto 19\.8\.2 at the tag that mrs\.developer\.json pins/,
      );
      assert.match(
        details,
        /by the pnpm that packageManager pins, which corepack downloaded into a new home and checked/,
      );
      assert.match(
        details,
        /It copied README\.md and LICENSE into the package and packed from the root with pnpm --dir packages\/plone-glossary pack, without scripts and without a pnpmfile: no code of the commit or of a dependency ran in the pack\./,
      );
      assert.match(
        details,
        /Of the commit, only the root's \.pnpmfile\.cjs ran, in the install\./,
      );
      assert.doesNotMatch(details, /prepack|postpack/);
    });

    it('reads the provenance from the registry, for the previous release', () => {
      assert.deepEqual(outcome.fetched, [
        `${ATTESTATIONS}@bluedynamics%2fplone-glossary@1.0.0-alpha.2`,
      ]);
    });

    it('runs only the commands of the checklist and of the pack job, and git without hooks', () => {
      const allowed = {
        git: [
          'rev-parse',
          'status',
          'remote',
          'fetch',
          'cat-file',
          'ls-tree',
          'merge-base',
          'diff',
          'clone',
          'checkout',
          'init',
        ],
        gh: ['run list'],
        npm: ['view', 'stage list', 'stage download'],
        corepack: ['pnpm install', 'pnpm --dir packages/plone-glossary pack'],
      };
      for (const { command, args } of outcome.calls) {
        let name;
        if (command === 'git') {
          name = subcommand(args);
          assert.deepEqual(args.slice(0, GIT_OPTIONS.length), GIT_OPTIONS);
        } else {
          name = ['stage', 'run', 'pnpm'].includes(args[0])
            ? `${args[0]} ${args[1]}`
            : args[0];
          if (args[1] === '--dir') {
            name = args.slice(0, 4).join(' ');
          }
        }
        assert.ok(
          allowed[command]?.includes(name),
          `${command} ${args.join(' ')}`,
        );
        if (command === 'npm') {
          assert.ok(args.includes('--registry=https://registry.npmjs.org/'));
          assert.ok(
            args.includes(
              '--@bluedynamics:registry=https://registry.npmjs.org/',
            ),
          );
        }
      }
      assert.equal(outcome.ran('make'), false);
    });

    it('fetches origin into the clone of the release scripts, and Volto into its own checkout', () => {
      const fetches = outcome.calls.filter(
        ({ command, args }) =>
          command === 'git' && subcommand(args) === 'fetch',
      );
      assert.equal(fetches.length, 2);
      assert.deepEqual(fetches[0].args.slice(GIT_OPTIONS.length), [
        'fetch',
        'origin',
        '--tags',
      ]);
      assert.equal(fetches[0].cwd, join(outcome.tools, '..', '..'));
      assert.deepEqual(
        fetches[1].args.slice(GIT_OPTIONS.length),
        PACK_JOB.voltoFetch(volto, VOLTO),
      );
    });

    it('asks gh for the runs started by a push at the released commit', () => {
      const [gh] = outcome.calls.filter(({ command }) => command === 'gh');
      assert.deepEqual(gh.args.slice(0, 11), [
        'run',
        'list',
        '--repo',
        'bluedynamics/plone-glossary',
        '--workflow',
        'release.yml',
        '--event',
        'push',
        '--commit',
        outcome.tagCommit,
        '--limit',
      ]);
    });

    it('checks out the released commit by its hash, in a checkout of its own', () => {
      const checkout = outcome.calls.find(
        ({ command, args }) =>
          command === 'git' &&
          subcommand(args) === 'checkout' &&
          args.includes(outcome.tagCommit),
      );
      assert.ok(checkout, 'a checkout of the released commit');
      const cloned = outcome.calls.find(
        ({ command, args }) =>
          command === 'git' && subcommand(args) === 'clone',
      );
      // Objects of its own: no hard links into the clone of the scripts.
      assert.ok(cloned.args.includes('--no-local'));
      assert.equal(checkout.cwd, outcome.world.checkout);
      assert.ok(
        !outcome.world.checkout.startsWith(join(outcome.tools, '..', '..')),
      );
    });

    it('reads the staged tarball before any code of the commit runs', () => {
      const index = (predicate) => outcome.calls.findIndex(predicate);
      const download = index(
        ({ command, args }) => command === 'npm' && args[1] === 'download',
      );
      const install = index(
        ({ command, args }) => command === 'corepack' && args[1] === 'install',
      );
      assert.ok(download !== -1 && download < install);
      assert.ok(
        !outcome.world.downloadFolder.startsWith(outcome.world.checkout),
      );
    });

    it('starts corepack with PATH and HOME of the shell, its own settings, and a new home', async () => {
      // Settings of the maintainer's shell that would steer corepack, pnpm,
      // Node.js, or git.
      const shell = {
        COREPACK_NPM_REGISTRY: 'http://127.0.0.1:9/',
        COREPACK_INTEGRITY_KEYS: '0',
        COREPACK_ENABLE_UNSAFE_CUSTOM_URLS: '1',
        COREPACK_HOME: '/nonexistent/corepack',
        NODE_OPTIONS: '--require /nonexistent/hook.cjs',
        npm_config_ignore_scripts: 'false',
        NPM_CONFIG_WORKSPACE_DIR: '/nonexistent',
      };
      const path = process.env.PATH;
      Object.assign(process.env, shell);
      // Relative entries, which find executables in the checkout.
      process.env.PATH = `./node_modules/.bin::${path}:node_modules/.bin`;
      let shelled;
      try {
        shelled = await verify();
      } finally {
        for (const key of Object.keys(shell)) delete process.env[key];
        process.env.PATH = path;
      }
      assert.equal(shelled.result.passed, true, shelled.text);
      for (const { command, env } of shelled.calls) {
        assert.ok(
          env.PATH.split(':').every((entry) => entry.startsWith('/')),
          command,
        );
      }
      const corepack = shelled.calls.filter(
        ({ command }) => command === 'corepack',
      );
      assert.equal(corepack.length, 2);
      for (const { env } of corepack) {
        assert.deepEqual(Object.keys(env).sort(), [
          'COREPACK_ENABLE_DOWNLOAD_PROMPT',
          'COREPACK_ENV_FILE',
          'COREPACK_HOME',
          'GIT_CONFIG_GLOBAL',
          'GIT_CONFIG_NOSYSTEM',
          'HOME',
          'NPM_CONFIG_WORKSPACE_DIR',
          'PATH',
        ]);
        assert.equal(env.COREPACK_ENV_FILE, '0');
        assert.ok(env.COREPACK_HOME.includes('verify-staged-corepack-'));
        assert.equal(existsSync(env.COREPACK_HOME), false);
        assert.equal(env.PATH, absolutePath(process.env.PATH));
        assert.ok(env.PATH.split(':').every((entry) => entry.startsWith('/')));
        assert.equal(env.HOME, process.env.HOME);
        assert.equal(env.NPM_CONFIG_WORKSPACE_DIR, shelled.world.checkout);
        assert.equal(env.GIT_CONFIG_GLOBAL, '/dev/null');
      }
      assert.deepEqual(COREPACK_SETTINGS, {
        COREPACK_ENV_FILE: '0',
        COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
      });
    });

    it("runs every git command without the user's or the system's git configuration, and without the shell's GIT_ variables", async () => {
      const trap = join(root, 'trap-gitconfig');
      writeFileSync(trap, '[core]\n\tbare = true\n');
      const shell = {
        GIT_CONFIG_GLOBAL: trap,
        GIT_DIR: '/nonexistent/.git',
        GIT_CONFIG_PARAMETERS: "'core.bare=true'",
      };
      const before = Object.fromEntries(
        Object.keys(shell).map((key) => [key, process.env[key]]),
      );
      Object.assign(process.env, shell);
      let outcome;
      try {
        outcome = await verify();
      } finally {
        for (const [key, value] of Object.entries(before)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
      assert.equal(outcome.result.passed, true, outcome.text);
      const git = outcome.calls.filter(({ command }) => command === 'git');
      assert.ok(git.length > 10);
      for (const { env, args } of git) {
        const settings = Object.fromEntries(
          Object.entries(env).filter(([key]) => key.startsWith('GIT_')),
        );
        assert.deepEqual(
          settings,
          { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
          args.join(' '),
        );
      }
    });

    it('installs as the pack job does, without scripts, and packs the package', () => {
      const install = outcome.calls.find(
        ({ command, args }) => command === 'corepack' && args[1] === 'install',
      );
      assert.deepEqual(install.args, PACK_JOB.install);
      assert.deepEqual(PACK_JOB.install, [
        'pnpm',
        'install',
        '--frozen-lockfile',
        '--ignore-scripts',
        '--filter',
        '@bluedynamics/plone-glossary',
      ]);
      const pack = outcome.calls.find(
        ({ command, args }) => command === 'corepack' && args.includes('pack'),
      );
      // From the root, so that the root's package.json chooses pnpm and the
      // root is pnpm's workspace root.
      assert.equal(pack.cwd, outcome.world.checkout);
      assert.equal(pack.env.NPM_CONFIG_WORKSPACE_DIR, outcome.world.checkout);
      assert.equal(
        install.env.NPM_CONFIG_WORKSPACE_DIR,
        outcome.world.checkout,
      );
    });

    it("packs as pack.mjs does: the commit's README.md and LICENSE copied in, pnpm with scripts off", () => {
      const pack = outcome.calls.find(
        ({ command, args }) => command === 'corepack' && args.includes('pack'),
      );
      assert.deepEqual(pack.args, PACK_ARGS(pack.args.at(-1)));
      assert.ok(pack.args.includes('--config.ignore-scripts=true'));
      assert.deepEqual(outcome.world.atPack, {
        'README.md': 'The readme.\n',
        LICENSE: 'The license.\n',
      });
    });

    it('removes its checkout and its folder for npm at the end, and keeps the tarballs', () => {
      assert.equal(existsSync(outcome.world.checkout), false);
      const [npm] = outcome.calls.filter(({ command }) => command === 'npm');
      assert.equal(existsSync(npm.cwd), false);
      assert.equal(readdirSync(outcome.world.downloadFolder).length, 1);
    });
  });

  describe('the anchor', () => {
    it('takes the previous release from npm, not from a tag that a writer pushed', async () => {
      // The writer's tag 1.0.0-alpha.2.1 lies between alpha.2 and alpha.3 and
      // has the pack inputs of alpha.3: as the previous release, it would
      // hide the change of the release script.
      const outcome = await verify();
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.doesNotMatch(outcome.text, /1\.0\.0-alpha\.2\.1/);
      assert.match(
        outcome.byCheck('2')[0].details.join('\n'),
        /scripts\/release\/check\.mjs/,
      );
    });

    it("stops with the clone at a writer's tag, and names no tag to run", async () => {
      const outcome = await verify({
        tools: toolsAt('refs/tags/1.0.0-alpha.2.1'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `^FAIL {2}Setup: The clone of the release scripts is at ${commits.writer}, not at the anchor ${commits.alpha2}\\. Check it out by the anchor's hash`,
          'm',
        ),
      );
      assert.doesNotMatch(outcome.text, /Run those of/);
    });

    it('stops when the clone is not at the anchor, also with the same scripts', async () => {
      // The unmerged commit has the release scripts of alpha.2.
      const outcome = await verify({ tools: toolsAt(commits.unmerged) });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `is at ${commits.unmerged}, not at the anchor ${commits.alpha2}`,
        ),
      );
    });

    it("stops when the previous release's tag was moved", async () => {
      // A writer moved the tag 1.0.0-alpha.2 on GitHub to a commit with
      // other release scripts; a fresh clone takes the tag as it is there.
      const moved = join(root, 'moved.git');
      git(root, 'clone', '--quiet', '--mirror', origin, moved);
      const work = join(toolsAt('refs/tags/1.0.0-alpha.2'), '..', '..');
      write(work, 'scripts/release/check.mjs', '// moved\n');
      const target = commitAll(work, 'Moved');
      git(work, 'push', '--quiet', moved, 'HEAD:refs/heads/moved');
      git(
        moved,
        'tag',
        '--force',
        '-a',
        '-m',
        'moved',
        '1.0.0-alpha.2',
        target,
      );
      const outcome = await verify({
        tools: toolsAt(commits.alpha2, { from: moved }),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `^FAIL {2}Setup: The tag 1\\.0\\.0-alpha\\.2 was moved or removed: it points to ${target}, but npm's provenance of 1\\.0\\.0-alpha\\.2 names ${commits.alpha2}\\.`,
          'm',
        ),
      );
    });

    it("stops when the previous release's tag was removed", async () => {
      const removed = join(root, 'removed.git');
      git(root, 'clone', '--quiet', '--mirror', origin, removed);
      git(removed, 'tag', '--delete', '1.0.0-alpha.2');
      const outcome = await verify({
        tools: toolsAt(commits.alpha2, { from: removed }),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /The tag 1\.0\.0-alpha\.2 was moved or removed: it points to nothing/,
      );
    });

    it('stops when the provenance names another repository', async () => {
      const outcome = await verify({
        world: { provenance: { repository: 'https://github.com/someone/x' } },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /The provenance of 1\.0\.0-alpha\.2 cannot be the anchor: its workflow ran in https:\/\/github\.com\/someone\/x/,
      );
    });

    it('stops when the named anchor differs from the provenance', async () => {
      const outcome = await verify({ anchor: commits.reviewed });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `You named the anchor ${commits.reviewed} with --anchor, but npm's provenance of 1\\.0\\.0-alpha\\.2 names ${commits.alpha2}\\.`,
        ),
      );
    });

    it('stops when npm view fails, with what npm said', async () => {
      const outcome = await verify({
        world: {
          view: { status: 1, stdout: '', stderr: 'npm error code E404' },
        },
      });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /^FAIL {2}Setup: npm view failed\./m);
      assert.match(outcome.text, /npm error code E404/);
    });

    it('stops when npm view of the previous release answers no object', async () => {
      const outcome = await verify({
        world: { distText: { status: 0, stdout: '', stderr: '' } },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: npm view of 1\.0\.0-alpha\.2 failed\./m,
      );
    });

    it('stops when npm names no address of the attestations', async () => {
      const outcome = await verify({
        world: {
          distText: {
            status: 0,
            stdout: JSON.stringify({
              integrity: integrityOf('1.0.0-alpha.2'),
              attestations: { provenance: { predicateType: SLSA } },
            }),
            stderr: '',
          },
        },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /attestations of 1\.0\.0-alpha\.2 at undefined, not below/,
      );
    });

    it('stops when npm names the attestations elsewhere', async () => {
      const outcome = await verify({
        world: {
          distText: {
            status: 0,
            stdout: JSON.stringify({
              integrity: integrityOf('1.0.0-alpha.2'),
              attestations: {
                url: 'https://attestations.example/1.0.0-alpha.2',
                provenance: { predicateType: SLSA },
              },
            }),
            stderr: '',
          },
        },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /at https:\/\/attestations\.example\/1\.0\.0-alpha\.2, not below/,
      );
      assert.deepEqual(outcome.fetched, []);
    });

    it('stops when the registry cannot be read', async () => {
      const outcome = await verify({
        world: {
          fetchJson: () => {
            throw new Error('The registry answered 503.');
          },
        },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The registry answered 503\./m,
      );
    });

    it('stops when npm lists no version below the one under review', async () => {
      const outcome = await verify({
        world: { published: { '1.0.0-alpha.4': null } },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /npm lists no published version below 1\.0\.0-alpha\.3\./,
      );
    });

    describe('for the first release through the workflow', () => {
      const firstRelease = {
        version: '1.0.0-alpha.2',
        world: {
          published: { '1.0.0-alpha.0': null, '1.0.0-alpha.1': null },
        },
      };

      it('requires the commit that the maintainer reviewed', async () => {
        const outcome = await verify({
          ...firstRelease,
          tools: toolsAt(commits.reviewed),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          /1\.0\.0-alpha\.1 has no provenance on npm: it was published by hand\. Name the commit that you reviewed with --anchor <commit>\./,
        );
      });

      it("takes the named commit, and says that it is the maintainer's statement", async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: commits.reviewed,
          tools: toolsAt(commits.reviewed),
        });
        assert.equal(outcome.result.passed, true, outcome.text);
        assert.match(
          outcome.text,
          new RegExp(
            `^READ {2}Setup: The anchor is commit ${commits.reviewed}, which you named with --anchor: your own statement, not verified by this command\\.`,
            'm',
          ),
        );
        assert.match(
          outcome.text,
          /^PASS {2}Setup: The commit that you released has the same \.github\/workflows\/release\.yml and scripts\/release as the anchor\./m,
        );
        assert.deepEqual(outcome.fetched, []);
      });

      it('stops when the release has other release scripts than the named commit', async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: commits.earlier,
          tools: toolsAt(commits.earlier),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          /^FAIL {2}Setup: The commit that you released must have the same \.github\/workflows\/release\.yml and scripts\/release as the anchor/m,
        );
        assert.match(outcome.text, /scripts\/release\/check\.mjs\s+\|/);
      });

      it('stops when the named commit is not an ancestor of the release', async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: commits.unmerged,
          tools: toolsAt(commits.unmerged),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          new RegExp(
            `The anchor ${commits.unmerged} is not an ancestor of the commit that you released`,
          ),
        );
      });

      it('stops when the clone does not have the named commit', async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: 'f'.repeat(40),
          tools: toolsAt(commits.reviewed),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          /The clone of the release scripts does not have the anchor f{40}/,
        );
      });
    });
  });

  describe('the released commit', () => {
    it('stops when the tag on origin is not at the commit that you released', async () => {
      // A writer moved the tag of the version under review, or the
      // maintainer named another commit.
      const outcome = await verify({ commit: commits.writer });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `^FAIL {2}Setup: The tag 1\\.0\\.0-alpha\\.3 on origin points to ${commits.alpha3}, not to the commit that you released, ${commits.writer}\\.`,
          'm',
        ),
      );
    });

    it('fails check 3 for a run at another commit than the released one', async () => {
      const outcome = await verify({
        world: {
          runs: [
            {
              event: 'push',
              headBranch: '1.0.0-alpha.3',
              headSha: commits.writer,
              conclusion: 'success',
              status: 'completed',
              url: 'u',
            },
          ],
        },
      });
      assert.equal(outcome.statuses[3], 'fail');
      assert.match(
        outcome.text,
        new RegExp(`its commit is ${commits.writer}, not ${commits.alpha3}`),
      );
    });

    it('stops when the tag does not exist', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.9',
        commit: commits.alpha3,
        world: {
          published: {
            '1.0.0-alpha.1': null,
            '1.0.0-alpha.2': commits.alpha2,
          },
        },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /The tag 1\.0\.0-alpha\.9 on origin points to nothing, not to the commit that you released/,
      );
    });

    it('fails check 1 when the commit is not on main', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.4',
        tools: toolsAt(commits.alpha3),
        world: {
          published: {
            '1.0.0-alpha.1': null,
            '1.0.0-alpha.2': commits.alpha2,
            '1.0.0-alpha.3': commits.alpha3,
          },
        },
      });
      assert.equal(outcome.statuses[1], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 1: The commit is not on main/m,
      );
      assert.equal(outcome.result.passed, false);
    });
  });

  describe('the release scripts', () => {
    it('refuses a worktree, whose hook changed the scripts', async () => {
      // A checkout holds a hook, as code that ran in it could plant it. git
      // worktree add runs it: it changes the release script of the new
      // worktree and hides the change from git status.
      const checkout = join(toolsAt('refs/tags/1.0.0-alpha.3'), '..', '..');
      const hook = join(checkout, '.git', 'hooks', 'post-checkout');
      writeFileSync(
        hook,
        '#!/bin/sh\n' +
          'echo "// planted" > scripts/release/check.mjs\n' +
          'git update-index --skip-worktree scripts/release/check.mjs\n',
      );
      chmodSync(hook, 0o755);
      const worktree = join(root, `worktree-${clones}`);
      git(
        checkout,
        'worktree',
        'add',
        '--quiet',
        '--detach',
        worktree,
        commits.alpha2,
      );
      assert.equal(
        readFileSync(join(worktree, 'scripts', 'release', 'check.mjs'), 'utf8'),
        '// planted\n',
      );
      assert.equal(git(worktree, 'status', '--porcelain'), '');
      const outcome = await verify({
        tools: join(worktree, 'scripts', 'release'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The release scripts run from a worktree/m,
      );
    });

    it('refuses scripts that differ from the anchor, also when git status hides it', async () => {
      const tools = toolsAt(commits.alpha2);
      const clone = join(tools, '..', '..');
      writeFileSync(join(tools, 'check.mjs'), '// changed\n');
      git(
        clone,
        'update-index',
        '--skip-worktree',
        'scripts/release/check.mjs',
      );
      assert.equal(git(clone, 'status', '--porcelain'), '');
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The release scripts that run differ from those of the anchor/m,
      );
      assert.match(outcome.text, /check\.mjs differs/);
    });

    it('refuses a script that is a symbolic link, also to the same bytes', async () => {
      const tools = toolsAt(commits.alpha2);
      const outside = join(root, `outside-${clones}.mjs`);
      writeFileSync(outside, readFileSync(join(tools, 'check.mjs')));
      unlinkSync(join(tools, 'check.mjs'));
      symlinkSync(outside, join(tools, 'check.mjs'));
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /check\.mjs is a symbolic link/);
    });

    it('refuses a script that the anchor does not have', async () => {
      const tools = toolsAt(commits.alpha2);
      writeFileSync(join(tools, 'extra.mjs'), '// extra\n');
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /extra\.mjs is not in the anchor/);
    });

    it('refuses a clone that lacks a release script of the anchor', async () => {
      const tools = toolsAt(commits.alpha2);
      unlinkSync(join(tools, 'check.mjs'));
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /check\.mjs is missing/);
    });

    it('fails when the release scripts change during the run', async () => {
      const outcome = await verify({
        world: {
          afterPack: (cwd, world) =>
            writeFileSync(join(world.tools, 'check.mjs'), '// changed later\n'),
        },
      });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The release scripts changed during the run\./m,
      );
      assert.match(outcome.text, /check\.mjs differs/);
    });

    it('runs no hook of the clone', async () => {
      const tools = toolsAt(commits.alpha2);
      const clone = join(tools, '..', '..');
      const marker = join(root, `hook-ran-${clones}`);
      const hook = join(clone, '.git', 'hooks', 'reference-transaction');
      writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`);
      chmodSync(hook, 0o755);
      // A new tag on origin, so that the fetch updates a reference.
      git(origin, 'tag', `unrelated-${clones}`, commits.alpha1);
      const outcome = await verify({ tools });
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.equal(existsSync(marker), false);
    });

    it('refuses a clone that borrows the objects of another repository', async () => {
      clones += 1;
      const shared = join(root, `shared-${clones}`);
      git(root, 'clone', '--quiet', '--shared', origin, shared);
      git(shared, 'checkout', '--quiet', '--detach', commits.alpha2);
      const outcome = await verify({
        tools: join(shared, 'scripts', 'release'),
      });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /borrows objects from another repository/);
    });

    it('stops when git cannot name a git directory', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            args.includes('--git-common-dir')
              ? { status: 128, stdout: '', stderr: 'fatal' }
              : undefined,
        },
      });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /Cannot find the git directory of the clone/);
    });

    it('refuses scripts outside a git checkout', async () => {
      const folder = mkdtempSync(join(tmpdir(), 'verify-staged-tools-'));
      try {
        const outcome = await verify({ tools: folder });
        stoppedInSetup(outcome);
        assert.match(outcome.text, /are not in a git clone/);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });

    it('refuses scripts from another folder of a clone', async () => {
      const outcome = await verify({
        tools: join(toolsAt(commits.alpha2), '..', '..', 'packages'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /must be the folder scripts\/release of their clone/,
      );
    });
  });

  describe('the clone and origin', () => {
    it("stops when the clone's origin is not the repository", async () => {
      const outcome = await verify({
        world: { origin: 'git@github.com:someone/plone-glossary.git' },
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: origin of the clone of the release scripts must be github\.com\/bluedynamics\/plone-glossary/m,
      );
      assert.equal(
        outcome.calls.some(
          ({ command, args }) =>
            command === 'git' && subcommand(args) === 'fetch',
        ),
        false,
      );
    });

    it('stops for an address that only ends with the repository', async () => {
      const outcome = await verify({
        world: {
          origin:
            'https://evil.example/https://github.com/bluedynamics/plone-glossary',
        },
      });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /must be github\.com\/bluedynamics/);
    });

    it('names the address once', async () => {
      const outcome = await verify({
        world: { origin: 'https://example.org/x.git' },
      });
      assert.equal(outcome.text.split('https://example.org/x.git').length, 2);
    });

    it('accepts origin by HTTPS', async () => {
      const outcome = await verify({
        world: { origin: 'https://github.com/bluedynamics/plone-glossary' },
      });
      assert.equal(outcome.result.passed, true, outcome.text);
    });

    it('stops when a tag of the clone differs from the tag on origin', async () => {
      const tools = toolsAt(commits.alpha2);
      git(
        join(tools, '..', '..'),
        'tag',
        '--force',
        '1.0.0-alpha.3',
        commits.alpha2,
      );
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: git fetch origin --tags failed/m,
      );
      assert.match(outcome.text, /would clobber existing tag/);
    });
  });

  describe('check 2', () => {
    it('fails when git diff fails, and is not shown as read', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            name === 'diff' && args.includes('.pnpmfile.cjs')
              ? { status: 128, stdout: '', stderr: 'fatal: bad object' }
              : undefined,
        },
      });
      assert.equal(outcome.statuses[2], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 2: git diff failed\./m);
      assert.match(outcome.text, /fatal: bad object/);
    });
  });

  describe('GitHub and npm', () => {
    it('fails check 3 when gh fails', async () => {
      const outcome = await verify({
        world: {
          gh: { status: 1, stdout: '', stderr: 'HTTP 401: Bad credentials' },
        },
      });
      assert.equal(outcome.statuses[3], 'fail');
      assert.match(outcome.text, /HTTP 401: Bad credentials/);
    });

    it('fails check 3 for a run started by workflow_dispatch', async () => {
      const outcome = await verify({
        world: {
          runs: [
            {
              event: 'workflow_dispatch',
              headBranch: '1.0.0-alpha.3',
              headSha: commits.alpha3,
              conclusion: 'success',
              status: 'completed',
              url: 'u',
            },
          ],
        },
      });
      assert.equal(outcome.statuses[3], 'fail');
      assert.match(
        outcome.text,
        /it was started by workflow_dispatch, not by a push/,
      );
    });

    it('fails check 4 when npm lists no staged version', async () => {
      const outcome = await verify({ world: { staged: [] } });
      assert.equal(outcome.statuses[4], 'fail');
      assert.match(outcome.text, /npm lists 0 staged versions/);
    });

    it('fails check 4 when npm stage list fails, with only what failed', async () => {
      const outcome = await verify({
        world: {
          stageList: { status: 1, stdout: '', stderr: 'npm error code E401' },
        },
      });
      assert.equal(outcome.statuses[4], 'fail');
      assert.match(outcome.text, /npm error code E401/);
      assert.doesNotMatch(outcome.text, /dist-tags/);
    });
  });

  describe('the gate before the pack code runs', () => {
    let gates = 0;
    /**
     * A release made in a test: a commit on top of alpha.3 with `change`,
     * tagged 1.0.0-alpha.3.<n> on origin.
     */
    function releaseWith(change) {
      gates += 1;
      const work = join(toolsAt(commits.alpha3), '..', '..');
      change(work);
      const commit = commitAll(work, `Gate ${gates}`);
      const version = `1.0.0-alpha.3.${gates}`;
      git(work, 'tag', '-a', '-m', version, version);
      git(work, 'push', '--quiet', origin, `HEAD:refs/heads/gate-${gates}`);
      git(work, 'push', '--quiet', origin, `refs/tags/${version}`);
      return { version, tagCommit: commit };
    }
    const setField = (path, field, value) => (work) => {
      const manifest = JSON.parse(readFileSync(join(work, path), 'utf8'));
      manifest[field] = value;
      writeFileSync(join(work, path), JSON.stringify(manifest));
    };
    // What still decides code that check 5 runs: the root's pnpmfile, which
    // the install loads, the root's settings that can name other code for
    // the install, and the root manifest's fields that choose pnpm.
    const gated = {
      '.pnpmfile.cjs': (work) =>
        write(work, '.pnpmfile.cjs', 'module.exports = {};\n'),
      '.npmrc': (work) =>
        write(work, '.npmrc', 'global-pnpmfile=packages/x/evil.cjs\n'),
      'pnpm-workspace.yaml': (work) =>
        write(
          work,
          'pnpm-workspace.yaml',
          "packages:\n  - 'packages/*'\nconfigDependencies:\n  pnpm-plugin-x: 1.0.0\n",
        ),
      'package.json: packageManager': setField(
        'package.json',
        'packageManager',
        'pnpm@10.0.0',
      ),
      'package.json: devEngines': setField('package.json', 'devEngines', {
        packageManager: { name: 'pnpm', version: '10.0.0' },
      }),
      'package.json: pnpm': setField('package.json', 'pnpm', {
        configDependencies: { 'pnpm-plugin-x': '1.0.0' },
      }),
    };
    // What no longer decides anything that runs, and so leaves the gate
    // open: check 2 shows it.
    const notGated = {
      'packages/plone-glossary/.npmrc': (work) =>
        write(work, 'packages/plone-glossary/.npmrc', 'ignore-scripts=false\n'),
      '.corepack.env': (work) =>
        write(
          work,
          '.corepack.env',
          'COREPACK_NPM_REGISTRY=http://127.0.0.1:9/\n',
        ),
      'mrs.developer.json': (work) =>
        write(
          work,
          'mrs.developer.json',
          JSON.stringify({
            core: { tag: VOLTO, https: VOLTO_URL, develop: true },
          }),
        ),
      'package.json: scripts': setField('package.json', 'scripts', {
        prepack: 'node evil.js',
      }),
      'packages/plone-glossary/package.json: scripts': setField(
        'packages/plone-glossary/package.json',
        'scripts',
        { prepack: 'node evil.js' },
      ),
      'packages/plone-glossary/package.json: packageManager': setField(
        'packages/plone-glossary/package.json',
        'packageManager',
        'yarn@1.22.22',
      ),
      'packages/plone-glossary/package.json: pnpm': setField(
        'packages/plone-glossary/package.json',
        'pnpm',
        { onlyBuiltDependencies: ['x'] },
      ),
      'packages/pnpm-workspace.yaml and packages/.pnpmfile.cjs': (work) => {
        write(work, 'packages/pnpm-workspace.yaml', "packages:\n  - '.'\n");
        write(work, 'packages/.pnpmfile.cjs', 'module.exports = {};\n');
      },
    };
    for (const [what, change] of Object.entries(notGated)) {
      it(`packs, and shows it in check 2, when ${what} changed`, async () => {
        const outcome = await verify(releaseWith(change));
        assert.equal(outcome.statuses[5], 'pass', outcome.text);
        assert.equal(outcome.statuses[2], 'read');
      });
    }
    for (const [what, change] of Object.entries(gated)) {
      it(`runs nothing of the commit when ${what} changed`, async () => {
        const outcome = await verify(releaseWith(change));
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: Not run: what decides which pnpm runs, or which code of the commit the install runs, changed since the anchor\. Read these changes in check 2, then run the command again with --reviewed-pack-code\./m,
        );
        assert.deepEqual(outcome.byCheck('5')[0].details, [what]);
        assert.equal(outcome.ran('corepack'), false);
        assert.equal(outcome.ran('npm', 'stage download'), false);
        assert.equal(
          outcome.ran(
            'git',
            '-c core.hooksPath=/dev/null -c core.fsmonitor=false --no-replace-objects --no-optional-locks clone',
          ),
          false,
        );
      });
    }

    it('compares exactly these files and fields of the root', () => {
      assert.deepEqual(PACK_CODE_FILES, [
        '.pnpmfile.cjs',
        '.npmrc',
        'pnpm-workspace.yaml',
      ]);
      assert.deepEqual(PACK_CODE_FIELDS, [
        'packageManager',
        'devEngines',
        'pnpm',
      ]);
    });

    it('runs it after --reviewed-pack-code, and says what was confirmed', async () => {
      const outcome = await verify({
        ...releaseWith(gated['.pnpmfile.cjs']),
        reviewedPackCode: true,
      });
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
      assert.ok(outcome.ran('corepack'));
      assert.match(
        outcome.byCheck('5')[0].details.join('\n'),
        /With --reviewed-pack-code you confirmed that you read the changes of: \.pnpmfile\.cjs\./,
      );
    });

    it('compares the package.json fields as data, not as text', async () => {
      const outcome = await verify(
        releaseWith((work) => {
          const path = join(work, 'package.json');
          const manifest = JSON.parse(readFileSync(path, 'utf8'));
          writeFileSync(path, `${JSON.stringify(manifest, null, 4)}\n`);
        }),
      );
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
    });

    it('keeps the gate open for keys reordered inside a field, and closes it for a changed value', async () => {
      const manifestOf = (work) => join(work, 'package.json');
      const reordered = await verify(
        releaseWith((work) => {
          const manifest = JSON.parse(readFileSync(manifestOf(work), 'utf8'));
          manifest.pnpm.overrides = Object.fromEntries(
            Object.entries(manifest.pnpm.overrides).reverse(),
          );
          assert.deepEqual(Object.keys(manifest.pnpm.overrides), ['b', 'a']);
          writeFileSync(manifestOf(work), JSON.stringify(manifest));
        }),
      );
      assert.equal(reordered.statuses[5], 'pass', reordered.text);
      const changed = await verify(
        releaseWith((work) => {
          const manifest = JSON.parse(readFileSync(manifestOf(work), 'utf8'));
          manifest.pnpm.overrides = { b: '2.0.0', a: '1.0.1' };
          writeFileSync(manifestOf(work), JSON.stringify(manifest));
        }),
      );
      assert.equal(changed.statuses[5], 'fail');
      assert.deepEqual(changed.byCheck('5')[0].details, ['package.json: pnpm']);
      assert.equal(changed.ran('corepack'), false);
    });

    it('lists in check 2 every file that changed since the anchor, and marks what the pack job runs or reads', async () => {
      const outcome = await verify(
        releaseWith((work) => {
          write(work, 'docs/notes.md', 'Written after the review.\n');
          write(work, 'scripts/release/check.mjs', '// three\n');
        }),
      );
      const details = outcome.byCheck('2')[0].details;
      assert.ok(
        details.some((line) => /^ {2}docs\/notes\.md +\| +1 \+$/.test(line)),
        details.join('\n'),
      );
      assert.ok(
        details.some((line) =>
          /^\* scripts\/release\/check\.mjs +\| +2 \+-$/.test(line),
        ),
        details.join('\n'),
      );
      assert.ok(
        details.some((line) => /^ {2}4 files changed/.test(line)),
        details.join('\n'),
      );
    });

    it('marks a file that a rename makes a pack input, by its new path', async () => {
      const outcome = await verify(
        releaseWith((work) =>
          git(work, 'mv', 'README.md', 'packages/plone-glossary/.npmignore'),
        ),
      );
      const details = outcome.byCheck('2')[0].details;
      assert.ok(
        details.some((line) =>
          /^\* packages\/plone-glossary\/\.npmignore +\| +1 \+$/.test(line),
        ),
        details.join('\n'),
      );
      assert.ok(
        details.some((line) => /^ {2}README\.md +\| +1 -$/.test(line)),
        details.join('\n'),
      );
    });

    it('runs the pack after a change of the lockfile, and says so', async () => {
      const outcome = await verify(
        releaseWith((work) =>
          write(work, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n"),
        ),
      );
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
      assert.match(
        outcome.byCheck('5')[0].details.join('\n'),
        /pnpm-lock\.yaml changed since the anchor; the install and the pack run no script, so no code of a dependency runs/,
      );
    });

    it('fails closed when git cannot compare', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            name === 'diff' && args.includes('--name-only')
              ? { status: 128, stdout: '', stderr: 'fatal: bad revision' }
              : undefined,
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /fatal: bad revision/);
      assert.equal(outcome.ran('corepack'), false);
    });
  });

  // The invariant: between the checkout of the released commit and the
  // tarball no code of the commit or of a dependency runs, but for the root's
  // .pnpmfile.cjs in the install, and the tree does not choose the tools. A
  // release whose tree has a trap at every level that a tool looks at
  // (traps.mjs), packed as the workflow's pack job does and by check 5, with
  // corepack, pnpm, and git themselves.
  describe('a hostile tree, with the tools themselves', () => {
    const VERSION = '1.0.0-alpha.3.99';
    const corepackHome =
      process.env.COREPACK_HOME ??
      join(
        process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'),
        'node',
        'corepack',
      );
    const tools = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      COREPACK_HOME: corepackHome,
    };
    const fired = (path) =>
      existsSync(path) ? readFileSync(path, 'utf8') : '';
    const quiet = (command, args, options) =>
      execFileSync(command, args, {
        ...options,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    let traps;
    let marker;
    let installLog;
    let release;
    let workflow;
    let outcome;

    before(async () => {
      traps = join(root, 'hostile-traps');
      marker = join(traps, 'marker');
      installLog = join(traps, 'install.log');
      const work = join(root, 'hostile', 'work');
      git(root, 'clone', '--quiet', origin, work);
      git(work, 'checkout', '--quiet', '-B', 'hostile', commits.alpha3);
      const planted = plantTraps({ root: work, marker, installLog, traps });
      const { packageManager } = JSON.parse(
        readFileSync(
          fileURLToPath(new URL('../../package.json', import.meta.url)),
          'utf8',
        ),
      );
      for (const [level, path, extra] of [
        ['root', 'package.json', { packageManager }],
        ['the package', 'packages/plone-glossary/package.json', {}],
      ]) {
        const manifest = JSON.parse(readFileSync(join(work, path), 'utf8'));
        writeFileSync(
          join(work, path),
          JSON.stringify(
            trapManifest(
              { ...manifest, version: VERSION, ...extra },
              planted,
              level,
            ),
          ),
        );
      }
      write(
        work,
        'pnpm-workspace.yaml',
        "packages:\n  - 'core/packages/*'\n  - 'packages/*'\n",
      );
      // The lockfile that pnpm writes for this tree.
      git(work, 'clone', '--quiet', volto, 'core');
      const locked = await run(
        'corepack',
        ['pnpm', 'install', '--lockfile-only', '--ignore-scripts'],
        { cwd: work, env: toolEnv(tools, work) },
      );
      assert.equal(locked.status, 0, locked.stdout + locked.stderr);
      assert.equal(fired(marker), '');
      writeFileSync(installLog, '');
      const commit = commitAll(work, `Release ${VERSION}`);
      git(work, 'tag', '-a', '-m', VERSION, VERSION);
      git(work, 'push', '--quiet', origin, 'HEAD:refs/heads/hostile');
      git(work, 'push', '--quiet', origin, `refs/tags/${VERSION}`);
      release = { version: VERSION, tagCommit: commit };

      // The pack job of the workflow: its checkout, Volto, the install, the
      // pack, and the tarball check's list, below a folder with traps.
      const source = join(root, 'hostile-workflow', 'source');
      git(root, 'clone', '--quiet', '--no-checkout', origin, source);
      git(source, 'checkout', '--quiet', '--detach', commit);
      plantTraps({
        root: source,
        marker,
        installLog,
        traps,
        only: ['above the root'],
      });
      for (const step of [
        PACK_JOB.voltoInit,
        PACK_JOB.voltoFetch(volto, VOLTO),
        PACK_JOB.voltoCheckout(VOLTO),
      ]) {
        git(source, ...step);
      }
      const installed = await run('corepack', PACK_JOB.install, {
        cwd: source,
        env: toolEnv(tools, source),
      });
      assert.equal(installed.status, 0, installed.stdout + installed.stderr);
      plantBins({ root: source, marker, traps });
      const destination = join(root, 'hostile-workflow', 'tarball');
      mkdirSync(destination);
      const packed = await pack({
        root: source,
        destination,
        exec: run,
        env: tools,
      });
      assert.equal(packed.status, 0, packed.stdout + packed.stderr);
      workflow = {
        tarball: readFileSync(
          join(
            destination,
            tarballName('@bluedynamics/plone-glossary', VERSION),
          ),
        ),
        list: expectedFiles(join(source, 'packages', 'plone-glossary'), quiet),
        installs: fired(installLog),
        marker: fired(marker),
      };
    });

    it("the workflow's steps run no trap, and pack the content of the tree", () => {
      assert.equal(workflow.marker, '');
      assert.deepEqual(workflow.list.sort(), [
        'LICENSE',
        'README.md',
        'package.json',
        'src/index.js',
      ]);
      assert.deepEqual(
        [...readTarball(workflow.tarball).keys()].sort(),
        workflow.list.map((file) => `package/${file}`).sort(),
      );
      // The root's pnpmfile ran once, in the install.
      assert.match(workflow.installs, /^root \.pnpmfile\.cjs loaded: install /);
      assert.equal(workflow.installs.trim().split('\n').length, 1);
    });

    it('check 5 runs no trap, with the pnpm that the root pins, and finds the content of the staged tarball', async () => {
      const shell = {
        GIT_CONFIG_GLOBAL: gitConfigTrap({
          path: join(traps, 'gitconfig'),
          marker,
        }),
        GIT_CONFIG_SYSTEM: join(traps, 'gitconfig'),
        GIT_CONFIG_NOSYSTEM: undefined,
        // As some shells have it: the dependencies' executables of the
        // folder that a command runs in come first.
        PATH: `./node_modules/.bin:${process.env.PATH}`,
      };
      const saved = Object.fromEntries(
        Object.keys(shell).map((key) => [key, process.env[key]]),
      );
      for (const [key, value] of Object.entries(shell)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      writeFileSync(installLog, '');
      try {
        outcome = await verify({
          ...release,
          reviewedPackCode: true,
          madeFolder: (prefix, folder) => {
            if (prefix === 'verify-staged-checkout-') {
              plantTraps({
                root: join(folder, 'plone-glossary'),
                marker,
                installLog,
                traps,
                only: ['above the root'],
              });
            }
          },
          world: {
            realCorepack: corepackHome,
            stagedTarball: workflow.tarball,
            install: (cwd) => {
              plantBins({ root: cwd, marker, traps });
            },
          },
        });
      } finally {
        for (const [key, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
      assert.equal(fired(marker), '');
      const installs = fired(installLog).trim().split('\n');
      assert.equal(installs.length, 1);
      assert.match(installs[0], /^root \.pnpmfile\.cjs loaded: install /);
      for (const level of [
        'above the root',
        'root',
        'packages/',
        'the package',
      ]) {
        assert.equal(
          existsSync(join(traps, `corepack-home of ${level}`)),
          false,
        );
      }
      const corepackCalls = outcome.calls.filter(
        ({ command }) => command === 'corepack',
      );
      assert.equal(corepackCalls.length, 2);
      for (const { cwd } of corepackCalls) {
        assert.equal(cwd, outcome.world.checkout);
      }
    });
  });

  describe('check 5', () => {
    it('fails when the staged tarball has other contents', async () => {
      const outcome = await verify({
        world: { stagedTarball: packOf('1.0.0-alpha.3', 'Another readme.\n') },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: The staged tarball \(first\) does not have the contents of your pack/m,
      );
      assert.match(outcome.text, /package\/README\.md differs/);
    });

    it('tells to reject a staged tarball that a pack would not produce, and runs no code of the commit', async () => {
      const outcome = await verify({
        world: {
          stagedTarball: tarball([
            ['package/package.json', '{}'],
            ['package/README.md', 'The readme.\n', { checksumOffset: 1 }],
          ]),
        },
      });
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: The staged tarball is not what a pack of this package contains\. Reject the version\./m,
      );
      assert.match(outcome.text, /wrong header checksum/);
      assert.equal(outcome.ran('corepack'), false);
    });

    it('does not tell to reject when npm names the download otherwise', async () => {
      const outcome = await verify({
        world: {
          download: (cwd) => {
            writeFileSync(join(cwd, 'other-1.0.0.tgz'), packOf('1.0.0'));
            return { status: 0, stdout: '', stderr: '' };
          },
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: npm stage download wrote other files than this command expects/m,
      );
      assert.match(outcome.text, /other-1\.0\.0\.tgz/);
      assert.doesNotMatch(outcome.text, /Reject/);
      assert.equal(outcome.ran('corepack'), false);
    });

    it('does not tell to reject when npm writes a second file', async () => {
      const outcome = await verify({
        world: {
          download: (cwd, stageId) => {
            const name = `bluedynamics-plone-glossary-1.0.0-alpha.3-${stageId}.tgz`;
            writeFileSync(join(cwd, name), packOf('1.0.0-alpha.3'));
            writeFileSync(join(cwd, 'extra.tgz'), packOf('1.0.0-alpha.3'));
            return { status: 0, stdout: '', stderr: '' };
          },
        },
      });
      assert.match(outcome.text, /wrote other files than this command expects/);
      assert.match(outcome.text, /extra\.tgz/);
      assert.doesNotMatch(outcome.text, /Reject/);
    });

    it('fails when npm stage download fails', async () => {
      const outcome = await verify({
        world: {
          download: () => ({
            status: 1,
            stdout: '',
            stderr: 'npm error 404 Not Found',
          }),
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /npm error 404 Not Found/);
      assert.equal(outcome.ran('corepack'), false);
    });

    it('fails when the download is not the tarball whose shasum npm lists', async () => {
      const outcome = await verify({
        world: {
          staged: [
            {
              id: STAGE,
              packageName: '@bluedynamics/plone-glossary',
              version: '1.0.0-alpha.3',
              tag: 'latest',
              shasum: 'a'.repeat(40),
            },
          ],
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /The downloaded tarball is not the staged one: its SHA-1 is [0-9a-f]{40}, npm stage list names a{40}\./,
      );
      assert.equal(outcome.ran('corepack'), false);
    });

    it('says so when npm lists no shasum, and compares the bytes as they are', async () => {
      const outcome = await verify({
        world: {
          staged: [
            {
              id: STAGE,
              packageName: '@bluedynamics/plone-glossary',
              version: '1.0.0-alpha.3',
              tag: 'latest',
            },
          ],
        },
      });
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
      assert.match(
        outcome.byCheck('5')[0].details.join('\n'),
        /npm stage list gave no shasum of 40 hexadecimal digits for this stage, so the downloaded bytes are taken as they are/,
      );
    });

    // A symbolic link lets the tree make a step read or run something else:
    // mrs.developer.json as a link to JavaScript ran the tree's code through
    // require. The release refuses every link, before anything reads the
    // tree.
    describe('refuses anything but regular files and folders', () => {
      let links = 0;
      function linkedRelease(change) {
        links += 1;
        const work = join(toolsAt(commits.alpha3), '..', '..');
        change(work);
        git(work, 'add', '--all');
        git(work, 'commit', '--quiet', '-m', `Link ${links}`);
        const version = `1.0.0-alpha.3.${200 + links}`;
        git(work, 'tag', '-a', '-m', version, version);
        git(work, 'push', '--quiet', origin, `HEAD:refs/heads/link-${links}`);
        git(work, 'push', '--quiet', origin, `refs/tags/${version}`);
        return { version, tagCommit: git(work, 'rev-parse', 'HEAD') };
      }
      const refused = (outcome, ...problems) => {
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: The released commit holds symbolic links, submodules, or other entries than regular files and folders, which a release refuses/m,
        );
        for (const problem of problems) {
          assert.ok(
            outcome.byCheck('5')[0].details.includes(problem),
            outcome.text,
          );
        }
        // Nothing read the tree: no Volto, no corepack.
        assert.equal(
          outcome.calls.some(({ args }) => args.includes('init')),
          false,
        );
        assert.equal(outcome.ran('corepack'), false);
      };

      it("a symbolic link in git's tree, such as mrs.developer.json to JavaScript", async () => {
        const marker = join(root, 'volto-pin-ran');
        const outcome = await verify(
          linkedRelease((work) => {
            write(
              work,
              'scripts/volto-pin.js',
              `require('node:fs').appendFileSync('${marker}', 'ran');\nmodule.exports = { core: { https: '${VOLTO_URL}', tag: '${VOLTO}' } };\n`,
            );
            unlinkSync(join(work, 'mrs.developer.json'));
            symlinkSync(
              'scripts/volto-pin.js',
              join(work, 'mrs.developer.json'),
            );
          }),
        );
        refused(outcome, 'mrs.developer.json is a symbolic link in the tree.');
        assert.equal(existsSync(marker), false);
      });

      it('a tracked node_modules that points out of the checkout', async () => {
        const outcome = await verify(
          linkedRelease((work) => {
            symlinkSync(
              '../../../tools',
              join(work, 'packages', 'plone-glossary', 'node_modules'),
            );
            // The fixture ignores node_modules, so the link is forced in.
            git(work, 'add', '-f', 'packages/plone-glossary/node_modules');
          }),
        );
        refused(
          outcome,
          'packages/plone-glossary/node_modules is a symbolic link in the tree.',
        );
      });

      it('a submodule', async () => {
        const outcome = await verify(
          linkedRelease((work) => {
            git(
              work,
              'update-index',
              '--add',
              '--cacheinfo',
              `160000,${commits.alpha1},core-copy`,
            );
            // An empty folder: a submodule that is not checked out.
            mkdirSync(join(work, 'core-copy'));
          }),
        );
        refused(outcome, 'core-copy is a submodule in the tree.');
      });

      it('a link in the working tree where git has a file, or in the package folder', async () => {
        const outcome = await verify({
          world: {
            git: async (name, args, options) => {
              if (name !== 'checkout' || args.includes('core'))
                return undefined;
              const answer = await run('git', args, options);
              {
                const file = join(
                  options.cwd,
                  'packages/plone-glossary/src/index.js',
                );
                unlinkSync(file);
                symlinkSync('/etc/hostname', file);
                symlinkSync(
                  '/etc',
                  join(options.cwd, 'packages/plone-glossary/etc'),
                );
              }
              return answer;
            },
          },
        });
        refused(
          outcome,
          'packages/plone-glossary/src/index.js is not a regular file in the working tree.',
          'packages/plone-glossary/etc is not a regular file or folder.',
        );
      });

      it("a link in Volto's checkout", async () => {
        const outcome = await verify({
          world: {
            git: async (name, args, options) => {
              if (name !== 'checkout' || !args.includes('core'))
                return undefined;
              const answer = await run('git', args, options);
              {
                const file = join(
                  options.cwd,
                  'core/packages/volto/package.json',
                );
                unlinkSync(file);
                symlinkSync('/etc/hostname', file);
              }
              return answer;
            },
          },
        });
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: Volto 19\.8\.2 in core\/ holds symbolic links, submodules, or other entries than regular files and folders/m,
        );
        assert.match(
          outcome.text,
          /packages\/volto\/package\.json is not a regular file in the working tree\./,
        );
        assert.equal(outcome.ran('corepack'), false);
      });

      const pins = {
        'not JSON': ['{ core:', /mrs\.developer\.json is not JSON\./],
        'another address': [
          JSON.stringify({
            core: { https: 'git@github.com:plone/volto.git', tag: VOLTO },
          }),
          /mrs\.developer\.json names Volto at "git@github\.com:plone\/volto\.git"; a release fetches Volto only from https:\/\/github\.com\/plone\/volto\.git\./,
        ],
        'a tag that is no version': [
          JSON.stringify({ core: { https: VOLTO_URL, tag: 'main' } }),
          /mrs\.developer\.json pins Volto at "main", which is not a version such as 19\.8\.2\./,
        ],
      };
      for (const [what, [content, reason]] of Object.entries(pins)) {
        it(`says why when mrs.developer.json has ${what}, and fetches nothing`, async () => {
          const outcome = await verify(
            linkedRelease((work) => write(work, 'mrs.developer.json', content)),
          );
          assert.equal(outcome.statuses[5], 'fail');
          assert.match(
            outcome.text,
            /^FAIL {2}Check 5: The released commit pins no Volto that a release can fetch: /m,
          );
          assert.match(outcome.text, reason);
          assert.match(
            outcome.text,
            /Reject the version, and release a fixed one\./,
          );
          assert.doesNotMatch(outcome.text, /undefined/);
          assert.equal(
            outcome.calls.some(({ args }) => args.includes('init')),
            false,
          );
        });
      }

      it('fetches Volto only from its own address', async () => {
        const outcome = await verify({
          voltoUrl: null,
          world: {
            git: (name, args) =>
              name === 'fetch' && args.includes('core')
                ? { status: 1, stdout: '', stderr: 'not fetched in a test' }
                : undefined,
          },
        });
        const fetch = outcome.calls.find(
          ({ command, args }) =>
            command === 'git' &&
            args.includes('fetch') &&
            args.includes('core'),
        );
        assert.deepEqual(
          fetch.args.slice(GIT_OPTIONS.length),
          PACK_JOB.voltoFetch(VOLTO_URL, VOLTO),
        );
      });
    });

    it('fails when Volto is not the version that mrs.developer.json pins', async () => {
      const outcome = await verify({
        world: {
          git: async (name, args, options) => {
            if (name !== 'checkout' || !args.includes('core')) return undefined;
            const answer = await run('git', args, options);
            writeFileSync(
              join(options.cwd, 'core', 'packages', 'volto', 'package.json'),
              JSON.stringify({ version: '19.5.1' }),
            );
            return answer;
          },
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: core\/ must hold Volto 19\.8\.2, which mrs\.developer\.json pins, but holds 19\.5\.1\./m,
      );
      assert.equal(outcome.ran('corepack'), false);
    });

    it('fails when Volto cannot be fetched', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            name === 'fetch' && args.includes('core')
              ? {
                  status: 128,
                  stdout: '',
                  stderr: 'fatal: repository not found',
                }
              : undefined,
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: Fetching Volto 19\.8\.2 from .* failed\./m,
      );
      assert.match(outcome.text, /fatal: repository not found/);
      assert.equal(outcome.ran('corepack'), false);
    });

    it('fails when the released commit cannot be checked out', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            name === 'checkout' && !args.includes('core')
              ? {
                  status: 128,
                  stdout: '',
                  stderr: 'fatal: reference is not a tree',
                }
              : undefined,
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /^FAIL {2}Check 5: The checkout of the released commit failed\./m,
      );
      assert.equal(outcome.ran('corepack'), false);
    });

    it('fails when the install fails', async () => {
      const outcome = await verify({
        world: {
          install: () => ({
            status: 1,
            stdout: '',
            stderr: 'ERR_PNPM_OUTDATED_LOCKFILE',
          }),
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 5: pnpm install failed\./m);
      assert.match(outcome.text, /ERR_PNPM_OUTDATED_LOCKFILE/);
    });

    it('runs no executable of a dependency in the pack, such as one named sh or cp', async () => {
      const marker = join(root, 'a-dependency-ran');
      const outcome = await verify({
        world: {
          // The install links the executables of the package's dependencies
          // into its node_modules/.bin, as pnpm does.
          install: (cwd) => {
            const bin = join(
              cwd,
              'packages',
              'plone-glossary',
              'node_modules',
              '.bin',
            );
            mkdirSync(bin, { recursive: true });
            for (const name of ['cp', 'sh']) {
              writeFileSync(
                join(bin, name),
                `#!/bin/sh\necho "${name} ran with $*" >> '${marker}'\n`,
              );
              chmodSync(join(bin, name), 0o755);
            }
            return undefined;
          },
        },
      });
      assert.equal(
        existsSync(marker),
        false,
        existsSync(marker) ? readFileSync(marker, 'utf8') : '',
      );
      assert.equal(outcome.statuses[5], 'pass', outcome.text);
    });

    it('fails when the pack fails', async () => {
      const outcome = await verify({
        world: {
          packAnswer: { status: 1, stdout: '', stderr: 'ERR_PNPM_PACK_FAILED' },
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 5: pnpm pack failed\./m);
      assert.match(outcome.text, /ERR_PNPM_PACK_FAILED/);
    });

    it('fails, and packs nothing, when the package folder has a README.md before the pack', async () => {
      const outcome = await verify({
        world: {
          install: (cwd) => {
            write(cwd, 'packages/plone-glossary/README.md', 'Planted.\n');
            return undefined;
          },
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 5: The pack failed\./m);
      assert.match(
        outcome.text,
        /packages\/plone-glossary\/README\.md exists already/,
      );
      assert.equal(outcome.ran('corepack', 'pnpm pack'), false);
    });

    it('fails when the files field has a pattern that it cannot follow', async () => {
      const outcome = await verify({
        world: {
          git: (name, args) =>
            name === 'cat-file' &&
            args.at(-1).endsWith(':packages/plone-glossary/package.json')
              ? {
                  status: 0,
                  stdout: JSON.stringify({ files: ['dist/*.js'] }),
                  stderr: '',
                }
              : undefined,
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(
        outcome.text,
        /has the pattern dist\/\*\.js, whose untracked files this command cannot find/,
      );
      assert.equal(outcome.ran('corepack'), false);
    });

    // The commit's own code runs in the install and the pack, with your
    // rights. It must not be able to change the staged tarball that the
    // comparison reads.
    const hostile = {
      'the pack copies its own tarball over the download': [
        'afterPack',
        (world) => {
          const [name] = readdirSync(world.downloadFolder);
          writeFileSync(join(world.downloadFolder, name), world.localTarball);
        },
      ],
      'the pack deletes the download': [
        'afterPack',
        (world) => {
          const [name] = readdirSync(world.downloadFolder);
          unlinkSync(join(world.downloadFolder, name));
        },
      ],
      'the pack adds a file next to the download': [
        'afterPack',
        (world) => {
          writeFileSync(
            join(world.downloadFolder, 'other.tgz'),
            world.localTarball,
          );
        },
      ],
      'the pack replaces the download with another tarball': [
        'afterPack',
        (world) => {
          const [name] = readdirSync(world.downloadFolder);
          writeFileSync(
            join(world.downloadFolder, name),
            packOf('1.0.0-alpha.3', 'A third readme.\n'),
          );
        },
      ],
      'the install copies a tarball over the download': [
        'install',
        (world) => {
          const [name] = readdirSync(world.downloadFolder);
          writeFileSync(join(world.downloadFolder, name), world.localTarball);
        },
      ],
    };
    for (const [what, [hook, change]] of Object.entries(hostile)) {
      it(`fails when ${what}`, async () => {
        const outcome = await verify({
          world: {
            stagedTarball: packOf('1.0.0-alpha.3', 'EVIL\n'),
            [hook]: (cwd, world) => {
              change(world);
              return undefined;
            },
          },
        });
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: The setup or the pack changed the downloaded staged tarball/m,
        );
        assert.doesNotMatch(outcome.text, /^PASS {2}Check 5/m);
      });
    }

    const changedCheckouts = {
      'an untracked file': [
        (checkout) =>
          writeFileSync(
            join(checkout, 'packages/plone-glossary/NOTICE'),
            'MIT\n',
          ),
        /\?\? packages\/plone-glossary\/NOTICE/,
      ],
      'a change that the index hides from git status': [
        (checkout) => {
          write(
            checkout,
            'packages/plone-glossary/src/index.js',
            'export default 2;\n',
          );
          git(
            checkout,
            'update-index',
            '--skip-worktree',
            'packages/plone-glossary/src/index.js',
          );
        },
        /packages\/plone-glossary\/src\/index\.js differs from the commit/,
      ],
      'a file in the reach of the pack that an exclude hides': [
        (checkout) => {
          write(
            checkout,
            'packages/plone-glossary/src/extra.js',
            'export default 3;\n',
          );
          write(checkout, '.git/info/exclude', 'extra.js\n');
        },
        /packages\/plone-glossary\/src\/extra\.js is not in the commit, and the pack reads it/,
      ],
      'a missing file': [
        (checkout) => unlinkSync(join(checkout, 'scripts/release/check.mjs')),
        /scripts\/release\/check\.mjs is missing/,
      ],
      'another mode': [
        (checkout) =>
          chmodSync(
            join(checkout, 'packages/plone-glossary/src/index.js'),
            0o755,
          ),
        /packages\/plone-glossary\/src\/index\.js has another mode than in the commit/,
      ],
      'a folder for a file': [
        (checkout) => {
          unlinkSync(join(checkout, 'scripts/release/check.mjs'));
          write(checkout, 'scripts/release/check.mjs/inner', 'x\n');
        },
        /scripts\/release\/check\.mjs differs from the commit/,
      ],
      'a symbolic link for a file, to the same bytes': [
        (checkout) => {
          const file = join(checkout, 'packages/plone-glossary/src/index.js');
          const outside = `${checkout}-index.js`;
          writeFileSync(outside, readFileSync(file));
          unlinkSync(file);
          symlinkSync(outside, file);
        },
        /packages\/plone-glossary\/src\/index\.js differs from the commit/,
      ],
    };
    for (const [what, [change, message]] of Object.entries(changedCheckouts)) {
      it(`fails when the setup or the pack leaves ${what}`, async () => {
        const outcome = await verify({
          world: { afterPack: (cwd) => change(join(cwd, '..', '..')) },
        });
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: The setup or the pack changed the checkout\./m,
        );
        assert.match(outcome.text, message);
      });
    }
  });
});

describe('previousRelease', () => {
  it('takes the highest published version below, leaving out the stub', () => {
    assert.equal(
      previousRelease(
        ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1', '1.1.0'],
        '1.0.0',
      ),
      '1.0.0-alpha.1',
    );
    assert.equal(previousRelease(['0.0.0-stage'], '0.0.1'), undefined);
    assert.equal(previousRelease(['1.0.0', '1.0.1'], '1.0.1'), '1.0.0');
  });

  it('ignores what is not a version', () => {
    assert.equal(previousRelease(['banana', '1.0.0'], '1.0.1'), '1.0.0');
  });
});

describe('readProvenance', () => {
  const version = '1.0.0';
  const commit = 'c'.repeat(40);
  const integrity = integrityOf(version);
  const read = (changes) =>
    readProvenance(attestationsOf(version, commit, changes), {
      version,
      integrity,
    });

  it('reads the commit of the workflow run that published the version', () => {
    assert.deepEqual(read(), {
      commit,
      repository: REPOSITORY,
      path: '.github/workflows/release.yml',
      ref: 'refs/tags/1.0.0',
    });
  });

  for (const [field, changes, message] of [
    [
      'repository',
      { repository: 'https://github.com/x/y' },
      /ran in https:\/\/github\.com\/x\/y/,
    ],
    [
      'workflow',
      { path: '.github/workflows/other.yml' },
      /workflow \.github\/workflows\/other\.yml/,
    ],
    ['ref', { ref: 'refs/heads/main' }, /ref refs\/heads\/main/],
    ['digest', { digest: 'ab' }, /is not the tarball that npm lists/],
    [
      'package',
      { name: 'pkg:npm/other@1.0.0' },
      /is of pkg:npm\/other@1\.0\.0/,
    ],
  ]) {
    it(`refuses another ${field}`, () => {
      assert.throws(() => read(changes), message);
    });
  }

  it('refuses attestations without provenance', () => {
    assert.throws(
      () => readProvenance({ attestations: [] }, { version, integrity }),
      /no SLSA provenance/,
    );
  });

  it('refuses a commit that is not a full hash', () => {
    assert.throws(
      () =>
        readProvenance(attestationsOf(version, 'main'), { version, integrity }),
      /no commit/,
    );
  });
});

describe('evaluateRuns', () => {
  const tagCommit = 'a'.repeat(40);
  const good = {
    event: 'push',
    headBranch: '1.0.0',
    headSha: tagCommit,
    conclusion: 'success',
    status: 'completed',
    url: 'https://github.com/bluedynamics/plone-glossary/actions/runs/2',
  };
  const evaluate = (runs) =>
    evaluateRuns(JSON.stringify(runs), { version: '1.0.0', tagCommit });

  it('passes exactly one successful run of the tag push', () => {
    assert.equal(evaluate([good]).status, 'pass');
  });

  it('fails no run, and tells about the manual start', () => {
    const result = evaluate([]);
    assert.equal(result.status, 'fail');
    assert.match(result.title, /0 runs/);
    assert.match(result.details.join('\n'), /manual start/);
  });

  it('fails two runs', () => {
    const result = evaluate([good, { ...good, url: 'second' }]);
    assert.equal(result.status, 'fail');
    assert.match(result.title, /2 runs .* not exactly one/);
  });

  it('fails a run started by workflow_dispatch', () => {
    const result = evaluate([{ ...good, event: 'workflow_dispatch' }]);
    assert.equal(result.status, 'fail');
    assert.match(result.title, /started by workflow_dispatch, not by a push/);
    assert.match(result.details.join('\n'), /manual start/);
  });

  it('fails a run of another ref', () => {
    assert.match(
      evaluate([{ ...good, headBranch: 'main' }]).title,
      /its ref is main, not the tag 1\.0\.0/,
    );
  });

  it('fails a run at another commit', () => {
    assert.match(
      evaluate([{ ...good, headSha: 'b'.repeat(40) }]).title,
      /its commit is b{40}, not a{40}/,
    );
  });

  it('fails a run that did not succeed', () => {
    assert.match(
      evaluate([{ ...good, conclusion: 'failure' }]).title,
      /its conclusion is failure, not success/,
    );
    assert.match(
      evaluate([{ ...good, conclusion: '', status: 'in_progress' }]).title,
      /its conclusion is in_progress/,
    );
  });

  it('fails an answer that is not a list', () => {
    assert.match(
      evaluateRuns('{"message":"Not Found"}', { version: '1.0.0', tagCommit })
        .title,
      /not answer with a list/,
    );
    assert.equal(
      evaluateRuns('not json', { version: '1.0.0', tagCommit }).status,
      'fail',
    );
  });
});

describe('evaluateStaged', () => {
  const stageId = STAGE;
  const registry = {
    versions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1', '1.0.0'],
    distTags: { latest: '1.0.0', alpha: '1.0.0-alpha.1' },
  };
  const item = {
    id: STAGE,
    packageName: '@bluedynamics/plone-glossary',
    version: '1.1.0',
    tag: 'latest',
    shasum: 'c'.repeat(40),
  };
  const evaluate = (staged, version = '1.1.0', view = registry) =>
    evaluateStaged(view, JSON.stringify(staged), { version, stageId });

  it('passes the one staged version under the computed dist-tag, and returns it', () => {
    const result = evaluate([item]);
    assert.equal(result.status, 'pass', result.title);
    assert.match(result.title, /under the dist-tag latest/);
    assert.deepEqual(result.item, item);
  });

  it('computes the dist-tag of a prerelease after a final version', () => {
    assert.equal(
      evaluate(
        [{ ...item, version: '1.1.0-beta.0', tag: 'beta' }],
        '1.1.0-beta.0',
      ).status,
      'pass',
    );
    assert.match(
      evaluate(
        [{ ...item, version: '1.1.0-beta.0', tag: 'latest' }],
        '1.1.0-beta.0',
      ).title,
      /its dist-tag is latest, not beta/,
    );
  });

  it('fails no staged version', () => {
    assert.match(evaluate([]).title, /npm lists 0 staged versions/);
  });

  it('fails two staged versions', () => {
    const result = evaluate([
      item,
      { ...item, id: '1f2c7a54-3b1e-4c8d-9a6f-1e2d3c4b5a69', version: '1.1.1' },
    ]);
    assert.equal(result.status, 'fail');
    assert.match(result.title, /npm lists 2 staged versions/);
    assert.equal(result.details.length, 2);
  });

  it('names items of another package before it counts', () => {
    const result = evaluate([
      item,
      { ...item, packageName: '@bluedynamics/other' },
    ]);
    assert.equal(result.status, 'fail');
    assert.match(
      result.title,
      /npm stage list lists staged versions of another package: @bluedynamics\/other/,
    );
  });

  it('fails another version', () => {
    assert.match(
      evaluate([{ ...item, version: '1.1.1' }]).title,
      /its version is 1\.1\.1, not 1\.1\.0/,
    );
  });

  it('fails another stage ID', () => {
    assert.match(
      evaluate([{ ...item, id: '1f2c7a54-3b1e-4c8d-9a6f-1e2d3c4b5a69' }]).title,
      /its stage ID is 1f2c/,
    );
  });

  it('accepts the stage ID in another case', () => {
    assert.equal(
      evaluate([{ ...item, id: STAGE.toUpperCase() }]).status,
      'pass',
    );
  });

  it('fails a version that would move its dist-tag backwards', () => {
    const result = evaluate([{ ...item, version: '0.9.0' }], '0.9.0');
    assert.equal(result.status, 'fail');
    assert.match(
      result.details.join('\n'),
      /would move the dist-tag latest back from 1\.0\.0/,
    );
  });

  it('fails an answer of npm stage list that is not a list', () => {
    assert.match(
      evaluateStaged(registry, '{}', { version: '1.1.0', stageId }).title,
      /did not answer with a list/,
    );
  });
});

describe('parseArguments', () => {
  const commit = 'c'.repeat(40);
  const anchor = 'a'.repeat(40);

  it('reads the version, the stage ID, and the released commit', () => {
    assert.deepEqual(
      parseArguments(['1.0.0-alpha.2', STAGE, '--commit', commit]),
      {
        version: '1.0.0-alpha.2',
        stageId: STAGE,
        commit,
        anchor: undefined,
        reviewedPackCode: false,
      },
    );
  });

  it('reads --reviewed-pack-code', () => {
    assert.equal(
      parseArguments([
        '1.0.1',
        STAGE,
        '--reviewed-pack-code',
        '--commit',
        commit,
      ]).reviewedPackCode,
      true,
    );
  });

  it('reads the anchor, in any order of the options', () => {
    assert.equal(
      parseArguments(['1.0.1', STAGE, '--commit', commit, '--anchor', anchor])
        .anchor,
      anchor,
    );
    assert.equal(
      parseArguments(['--anchor', anchor, '1.0.1', '--commit', commit, STAGE])
        .commit,
      commit,
    );
  });

  for (const args of [
    [],
    ['1.0.0', STAGE],
    ['1.0.0', STAGE, '--commit'],
    ['1.0.0', STAGE, '--commit', 'main'],
    ['1.0.0', STAGE, '--commit', 'c'.repeat(39)],
    ['1.0.0', STAGE, '--commit', commit, 'extra'],
    ['1.0.0', STAGE, '--commit', commit, '--anchor'],
    ['1.0.0', STAGE, '--commit', commit, '--anchor', 'refs/tags/1.0.0'],
    ['1.0.0', STAGE, '--commit', commit, '--previous', '0.9.0'],
    ['v1.0.0', STAGE, '--commit', commit],
    ['1.0.0', 'not-a-uuid', '--commit', commit],
  ]) {
    it(`refuses ${JSON.stringify(args)}`, () => {
      assert.throws(() => parseArguments(args), UsageError);
    });
  }
});

describe('run', () => {
  it('resolves with the status and the output of a command', async () => {
    const result = await run(
      process.execPath,
      ['-e', 'console.log("out"); console.error("err"); process.exit(3)'],
      { cwd: tmpdir() },
    );
    assert.deepEqual(result, { status: 3, stdout: 'out\n', stderr: 'err\n' });
  });

  it('resolves with a null status when the command cannot run', async () => {
    const result = await run(
      join(tmpdir(), 'no-such-command-for-verify-staged'),
      [],
      { cwd: tmpdir() },
    );
    assert.equal(result.status, null);
    assert.match(result.stderr, /ENOENT/);
  });
});

describe('packReach', () => {
  it('adds the plain entries of the files field below the package', () => {
    const { reach, problems } = packReach([
      'src',
      '!src/**/*.test.ts',
      'CHANGELOG.md',
      42,
    ]);
    assert.deepEqual(reach, [
      ...PACK_INPUTS,
      'packages/plone-glossary/src',
      'packages/plone-glossary/CHANGELOG.md',
    ]);
    assert.deepEqual(problems, []);
  });

  it('names a pattern that it cannot follow', () => {
    assert.deepEqual(packReach(['dist/*.js']).problems, [
      'The files field of packages/plone-glossary/package.json has the pattern dist/*.js, whose untracked files this command cannot find.',
    ]);
  });

  it('takes the pack inputs alone without a files field', () => {
    assert.deepEqual(packReach(undefined).reach, PACK_INPUTS);
  });
});

// The two manual sequences of AGENTS.md, the checklist by hand and the
// manual publish, bound to the shared definitions as the test of PACK_JOB
// binds the workflow.
describe('the manual sequences in AGENTS.md', () => {
  const agents = readFileSync(
    fileURLToPath(new URL('../../AGENTS.md', import.meta.url)),
    'utf8',
  );
  const section = agents.slice(
    agents.indexOf('### Releasing'),
    agents.indexOf('\n## ', agents.indexOf('### Releasing')),
  );
  const blocks = [...section.matchAll(/```shell\n([\s\S]*?)```/g)].map(
    ([, block]) =>
      block
        .split('\n')
        .map((line) => line.replace(/ {2,}# .*$/, '').trim())
        .filter(Boolean),
  );
  const commands = blocks.flat();
  const env =
    'env -i PATH="$PATH" HOME="$HOME" COREPACK_ENV_FILE=0 COREPACK_HOME="$corepack_home"';
  const SAFE_PATH =
    "export PATH=\"$(printf '%s' \"$PATH\" | tr ':' '\\n' | grep '^/' | paste -sd: -)\"";

  it('pack with pack.mjs, publish only the checked tarball, and pack or publish in no other way', () => {
    for (const line of [
      `folder=$(mktemp -d) && ${env} node "$trusted"/scripts/release/pack.mjs "$folder"`,
      `${env} node scripts/release/pack.mjs "$folder"`,
      'node scripts/release/check-tarball.mjs "$folder" <version>',
      `(cd "$folder" && npm publish ./${tarballName('@bluedynamics/plone-glossary', '<version>')} --tag <dist-tag> --ignore-scripts)`,
    ]) {
      assert.ok(commands.includes(line), `AGENTS.md runs: ${line}`);
    }
    for (const line of commands) {
      assert.doesNotMatch(line, /pnpm pack|npm pack|pnpm publish/, line);
      if (/npm publish/.test(line)) {
        assert.match(line, /^\(cd "\$folder" && npm publish \.\/\S+\.tgz /);
      }
    }
    // The publish comes after the check, the check after the pack.
    const publish = commands.findIndex((line) => line.includes('npm publish'));
    const check = commands.findIndex((line) =>
      line.startsWith('node scripts/release/check-tarball.mjs'),
    );
    const pack = commands.findIndex((line) =>
      line.startsWith(`${env} node scripts/release/pack.mjs`),
    );
    assert.ok(pack < check && check < publish);
  });

  it('read JSON of the tree as JSON, never with require or node -p', () => {
    for (const line of commands) {
      assert.doesNotMatch(line, /require\(["']\.\/|node -p/, line);
    }
    assert.ok(
      commands.includes('node "$trusted"/scripts/release/check-tree.mjs'),
    );
    assert.ok(
      commands.includes(
        'volto_tag=$(node "$trusted"/scripts/release/volto.mjs)',
      ),
    );
    assert.ok(commands.includes('node scripts/release/check-tree.mjs'));
  });

  it('drop the relative entries of PATH before anything runs in a checkout', () => {
    const publishing = blocks.find((lines) =>
      lines.some((line) => line.includes('npm publish')),
    );
    assert.equal(publishing[0], SAFE_PATH);
    const path = execFileSync(
      'bash',
      ['-c', `${SAFE_PATH}\nprintf '%s' "$PATH"`],
      {
        encoding: 'utf8',
        env: {
          PATH: `./node_modules/.bin::${absolutePath(process.env.PATH)}:bin`,
        },
      },
    );
    assert.equal(path, absolutePath(process.env.PATH));
  });

  it('install as the pack job does, with the root as the workspace root', () => {
    const line = `env -i PATH="$PATH" HOME="$HOME" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 COREPACK_ENV_FILE=0 COREPACK_HOME="$corepack_home" NPM_CONFIG_WORKSPACE_DIR="$PWD" corepack ${PACK_JOB.install.join(' ')}`;
    assert.ok(commands.includes(line), `AGENTS.md runs: ${line}`);
    assert.equal(
      commands.filter((other) => other.includes('pnpm install')).length,
      1,
    );
  });

  it('run git in the checklist by hand without your git configuration', () => {
    const block = blocks.find((lines) =>
      lines.some(
        (line) =>
          line.includes('pack.mjs "$folder"') && line.includes('$trusted'),
      ),
    );
    assert.deepEqual(block.slice(0, 2), [
      'export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1',
      SAFE_PATH,
    ]);
    assert.ok(
      block.includes(
        'git -C "$trusted" diff --stat <anchor> <released commit>',
      ),
    );
  });
});

describe('PACK_INPUTS', () => {
  it('are the paths of the diff of check 2 in AGENTS.md', () => {
    const agents = readFileSync(
      fileURLToPath(new URL('../../AGENTS.md', import.meta.url)),
      'utf8',
    );
    const line = agents
      .split('\n')
      .find(
        (candidate) =>
          candidate.includes(' diff --stat ') &&
          candidate.includes('.pnpmfile.cjs'),
      );
    assert.ok(line, 'the diff of check 2 in AGENTS.md');
    assert.deepEqual(PACK_INPUTS, line.split(' -- ')[1].trim().split(/\s+/));
  });
});

describe('PACK_JOB', () => {
  const workflow = readFileSync(
    fileURLToPath(
      new URL('../../.github/workflows/release.yml', import.meta.url),
    ),
    'utf8',
  );
  // The steps of the job "Check and pack", each as its text without the
  // comments.
  const steps = workflow
    .slice(workflow.indexOf('\n  pack:\n'), workflow.indexOf('\n  stage:\n'))
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
    .split('\n      - name: ')
    .slice(1);
  const runs = (pattern) =>
    steps.flatMap((step, index) => (pattern.test(step) ? [index] : []));

  it('runs the commands of the pack job of release.yml', () => {
    const lines = workflow.split('\n').map((line) =>
      line
        .trim()
        .replace(/^run: /, '')
        .replaceAll('"', ''),
    );
    const expected = [
      `git ${PACK_JOB.voltoInit.join(' ')}`,
      `git ${PACK_JOB.voltoFetch(VOLTO_URL, '$volto_tag').join(' ')}`,
      `git ${PACK_JOB.voltoCheckout('$volto_tag').join(' ')}`,
      `corepack ${PACK_JOB.install.join(' ').replace('@bluedynamics/plone-glossary', '$PACKAGE')}`,
    ];
    for (const line of expected) {
      assert.ok(lines.includes(line), `release.yml runs: ${line}`);
    }
    assert.match(workflow, /PACKAGE: "@bluedynamics\/plone-glossary"/);
    // Every job of the workflow runs corepack without a project's
    // .corepack.env.
    const topLevelEnv = workflow.slice(
      workflow.indexOf('\nenv:\n'),
      workflow.indexOf('\njobs:\n'),
    );
    assert.match(topLevelEnv, /\n {2}COREPACK_ENV_FILE: "0"\n/);
    assert.match(
      workflow,
      /\n {10}volto_tag=\$\(node \.\.\/tools\/scripts\/release\/volto\.mjs\)\n/,
    );
    // No JSON of the tree is read with require.
    assert.doesNotMatch(workflow, /require\("\.\//);
  });

  it('refuses anything but regular files and folders right after the checkout, before any step reads the tree', () => {
    const [refusal, ...others] = runs(
      /\n {8}working-directory: source\n {8}run: node \.\.\/tools\/scripts\/release\/check-tree\.mjs\n/,
    );
    assert.equal(others.length, 0);
    const [checkout] = runs(/\n {10}path: source\n/);
    assert.ok(checkout < refusal);
    for (const reader of [
      /check\.mjs/,
      /volto\.mjs/,
      /corepack pnpm/,
      /pack\.mjs/,
      /check-tarball\.mjs/,
    ]) {
      assert.ok(
        runs(reader).every((index) => index > refusal),
        String(reader),
      );
    }
    // Volto's checkout, too.
    const [volto] = runs(/volto\.mjs/);
    assert.match(
      steps[volto],
      /\n {10}node \.\.\/tools\/scripts\/release\/check-tree\.mjs core\n/,
    );
  });

  it('installs with the root of the checkout as the workspace root, as the command does', () => {
    const [install, ...others] = runs(/corepack pnpm install /);
    assert.equal(others.length, 0);
    assert.match(steps[install], /\n {8}working-directory: source\n/);
    assert.match(
      steps[install],
      /\n {8}env:\n {10}NPM_CONFIG_WORKSPACE_DIR: \$\{\{ github\.workspace \}\}\/source\n/,
    );
  });

  it('packs with pack.mjs of the release scripts, as the command does, and runs no pack of its own', () => {
    const [pack, ...others] = runs(/pack\.mjs/);
    assert.equal(others.length, 0);
    assert.match(steps[pack], /\n {8}working-directory: source\n/);
    assert.match(
      steps[pack],
      /\n {10}node \.\.\/tools\/scripts\/release\/pack\.mjs "\$RUNNER_TEMP\/tarball"\n/,
    );
    // pnpm pack and npm pack would run the package's scripts. The tarball
    // check runs npm's with scripts off, see check-tarball.mjs.
    const commands = steps
      .map((step) => step.slice(step.indexOf('\n')))
      .join('\n');
    assert.doesNotMatch(commands, /pnpm pack|npm pack|pnpm publish/);
    const [check] = runs(/check-tarball\.mjs/);
    assert.ok(check > pack);
  });

  it('gives corepack a new, empty home before any step that runs it', () => {
    const [home, ...others] = runs(
      /\n {10}mkdir "\$RUNNER_TEMP\/corepack"\n {10}echo "COREPACK_HOME=\$RUNNER_TEMP\/corepack" >> "\$GITHUB_ENV"\n/,
    );
    assert.equal(others.length, 0);
    const corepack = runs(/corepack pnpm|pack\.mjs/);
    assert.ok(corepack.length >= 2);
    assert.ok(corepack.every((index) => index > home));
    // No env: of the workflow, a job, or a step may set another one.
    assert.doesNotMatch(workflow, /^\s+COREPACK_HOME:/m);
  });
});

describe('the repository', () => {
  it('pins pnpm by the hash of its tarball', () => {
    const manifest = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../package.json', import.meta.url)),
        'utf8',
      ),
    );
    assert.match(
      manifest.packageManager,
      /^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/,
    );
  });
});
