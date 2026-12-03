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
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tarball } from './fixtures.mjs';
import { PACK_ARGS } from './pack.mjs';
import {
  COREPACK_SETTINGS,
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
    'package.json': JSON.stringify({ name: 'dev', version }),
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
    symlinkSync(
      'src/index.js',
      join(origin, 'packages', 'plone-glossary', 'link.js'),
    );
    commits.alpha1 = release(origin, '1.0.0-alpha.1', {
      '.gitignore': '/core\nnode_modules\n',
      'README.md': 'The readme.\n',
      LICENSE: 'The license.\n',
      'mrs.developer.json': JSON.stringify({
        core: { tag: VOLTO, https: volto },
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
      if (line.startsWith('corepack pnpm install ')) {
        world.checkout = options.cwd;
        return world.install?.(options.cwd, world) ?? ok();
      }
      const pnpmPack =
        /^corepack pnpm pack( --config\.ignore-scripts=true)? --pack-destination (\S+)$/.exec(
          line,
        );
      if (pnpmPack) {
        if (world.packAnswer) return world.packAnswer;
        // As pnpm: unless scripts are off, it runs prepack and postpack
        // through a shell that it looks up in a PATH that starts with
        // node_modules/.bin.
        const scripts = pnpmPack[1]
          ? {}
          : JSON.parse(readFileSync(join(options.cwd, 'package.json'), 'utf8'))
              .scripts ?? {};
        const script = (name) =>
          scripts[name] &&
          execFileSync('sh', ['-c', scripts[name]], {
            cwd: options.cwd,
            env: {
              ...options.env,
              PATH: `${join(options.cwd, 'node_modules', '.bin')}:${options.env.PATH}`,
            },
            stdio: 'ignore',
          });
        script('prepack');
        world.atPack = Object.fromEntries(
          ['README.md', 'LICENSE'].map((name) => {
            const path = join(options.cwd, name);
            return [name, existsSync(path) ? readFileSync(path, 'utf8') : null];
          }),
        );
        writeFileSync(
          join(pnpmPack[2], `bluedynamics-plone-glossary-${world.version}.tgz`),
          world.localTarball,
        );
        world.afterPack?.(options.cwd, world);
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
      makeFolder: (prefix) => {
        const folder = mkdtempSync(join(root, prefix));
        folders.push(folder);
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
        new RegExp(`changed since the anchor ${commits.alpha2}\\.`),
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
        /It copied README\.md and LICENSE into the package and packed with pnpm pack --config\.ignore-scripts=true: no script of the package or of a dependency ran\./,
      );
      assert.match(
        details,
        /It ran the commit's \.pnpmfile\.cjs, with the configuration that check 2 shows\./,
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
        corepack: ['pnpm install', 'pnpm pack'],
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

    it('starts corepack with a clean set of its settings and a new home', async () => {
      // Settings of the maintainer's shell that would steer corepack.
      const shell = {
        COREPACK_NPM_REGISTRY: 'http://127.0.0.1:9/',
        COREPACK_INTEGRITY_KEYS: '0',
        COREPACK_ENABLE_UNSAFE_CUSTOM_URLS: '1',
        COREPACK_HOME: '/nonexistent/corepack',
      };
      Object.assign(process.env, shell);
      let shelled;
      try {
        shelled = await verify();
      } finally {
        for (const key of Object.keys(shell)) delete process.env[key];
      }
      assert.equal(shelled.result.passed, true, shelled.text);
      const corepack = shelled.calls.filter(
        ({ command }) => command === 'corepack',
      );
      assert.equal(corepack.length, 2);
      for (const { env } of corepack) {
        const settings = Object.fromEntries(
          Object.entries(env).filter(([key]) => key.startsWith('COREPACK_')),
        );
        assert.deepEqual(Object.keys(settings).sort(), [
          'COREPACK_ENABLE_DOWNLOAD_PROMPT',
          'COREPACK_ENV_FILE',
          'COREPACK_HOME',
        ]);
        assert.equal(settings.COREPACK_ENV_FILE, '0');
        assert.ok(settings.COREPACK_HOME.includes('verify-staged-corepack-'));
        assert.equal(existsSync(settings.COREPACK_HOME), false);
        assert.equal(env.PATH, process.env.PATH);
      }
      assert.deepEqual(COREPACK_SETTINGS, {
        COREPACK_ENV_FILE: '0',
        COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
      });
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
        ({ command, args }) => command === 'corepack' && args[1] === 'pack',
      );
      assert.equal(
        pack.cwd,
        join(outcome.world.checkout, 'packages', 'plone-glossary'),
      );
    });

    it("packs as pack.mjs does: the commit's README.md and LICENSE copied in, pnpm with scripts off", () => {
      const pack = outcome.calls.find(
        ({ command, args }) => command === 'corepack' && args[1] === 'pack',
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
    const gated = {
      '.pnpmfile.cjs': (work) =>
        write(work, '.pnpmfile.cjs', 'module.exports = {};\n'),
      '.npmrc': (work) =>
        write(work, '.npmrc', 'registry=https://registry.example/\n'),
      'packages/plone-glossary/.npmrc': (work) =>
        write(work, 'packages/plone-glossary/.npmrc', 'ignore-scripts=false\n'),
      'pnpm-workspace.yaml': (work) =>
        write(work, 'pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n"),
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
          JSON.stringify({ core: { tag: VOLTO, https: volto, develop: true } }),
        ),
    };
    for (const path of [
      'package.json',
      'packages/plone-glossary/package.json',
    ]) {
      gated[`${path}: scripts`] = setField(path, 'scripts', {
        prepack: 'node evil.js',
      });
      gated[`${path}: packageManager`] = setField(
        path,
        'packageManager',
        'pnpm@10.0.0',
      );
      gated[`${path}: pnpm`] = setField(path, 'pnpm', {
        onlyBuiltDependencies: ['x'],
      });
      gated[`${path}: devEngines`] = setField(path, 'devEngines', {
        packageManager: { name: 'pnpm', version: '10.0.0' },
      });
    }
    for (const [what, change] of Object.entries(gated)) {
      it(`runs nothing of the commit when ${what} changed`, async () => {
        const outcome = await verify(releaseWith(change));
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: Not run: what decides the code that the setup and the pack run changed since the anchor\. Read these changes in check 2, then run the command again with --reviewed-pack-code\./m,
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
      const manifestOf = (work) =>
        join(work, 'packages', 'plone-glossary', 'package.json');
      const reordered = await verify(
        releaseWith((work) => {
          const manifest = JSON.parse(readFileSync(manifestOf(work), 'utf8'));
          manifest.scripts = Object.fromEntries(
            Object.entries(manifest.scripts).reverse(),
          );
          assert.deepEqual(Object.keys(manifest.scripts), [
            'postpack',
            'prepack',
          ]);
          writeFileSync(manifestOf(work), JSON.stringify(manifest));
        }),
      );
      assert.equal(reordered.statuses[5], 'pass', reordered.text);
      const changed = await verify(
        releaseWith((work) => {
          const manifest = JSON.parse(readFileSync(manifestOf(work), 'utf8'));
          manifest.scripts = {
            postpack: manifest.scripts.postpack,
            prepack: `${manifest.scripts.prepack} CHANGELOG.md`,
          };
          writeFileSync(manifestOf(work), JSON.stringify(manifest));
        }),
      );
      assert.equal(changed.statuses[5], 'fail');
      assert.deepEqual(changed.byCheck('5')[0].details, [
        'packages/plone-glossary/package.json: scripts',
      ]);
      assert.equal(changed.ran('corepack'), false);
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
        /^FAIL {2}Check 5: Fetching Volto 19\.8\.2 from .*, as mrs\.developer\.json names it, failed\./m,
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
      'a file for a symbolic link, with the same bytes': [
        (checkout) => {
          const link = join(checkout, 'packages/plone-glossary/link.js');
          unlinkSync(link);
          writeFileSync(link, 'src/index.js');
        },
        /packages\/plone-glossary\/link\.js differs from the commit/,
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
      `git ${PACK_JOB.voltoFetch('$volto_url', '$volto_tag').join(' ')}`,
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
      /volto_url=\$\(node -p 'require\("\.\/mrs\.developer\.json"\)\.core\.https'\)/,
    );
    assert.match(
      workflow,
      /volto_tag=\$\(node -p 'require\("\.\/mrs\.developer\.json"\)\.core\.tag'\)/,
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
