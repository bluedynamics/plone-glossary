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
import {
  PACK_INPUTS,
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
    if (args[index] === '-c') {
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
  const commits = {};

  // origin's main: alpha.1 without release scripts; two commits that add
  // them and change them; alpha.2, the first release through the workflow;
  // alpha.3 with a changed release script. Beside main: alpha.4 on a side
  // branch, a commit with alpha.2's scripts that is not on main, and a
  // writer's tag 1.0.0-alpha.2.1, never released, on a commit with the pack
  // inputs of alpha.3.
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'verify-staged-test-'));
    origin = join(root, 'origin');
    git(root, 'init', '--quiet', '--initial-branch=main', origin);
    mkdirSync(join(origin, 'packages', 'plone-glossary'), { recursive: true });
    symlinkSync(
      'src/index.js',
      join(origin, 'packages', 'plone-glossary', 'link.js'),
    );
    commits.alpha1 = release(origin, '1.0.0-alpha.1', {
      '.gitignore': '/core\n',
      'mrs.developer.json': JSON.stringify({ core: { tag: VOLTO } }),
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
  /**
   * A clone of `from` (origin), detached at `ref`, with Volto in core/ as
   * make install leaves it.
   */
  function checkout(ref, { volto = VOLTO, from = origin } = {}) {
    clones += 1;
    const directory = join(root, `clone-${clones}`);
    git(root, 'clone', '--quiet', from, directory);
    git(directory, 'checkout', '--quiet', '--detach', ref);
    if (volto) {
      write(
        directory,
        'core/packages/volto/package.json',
        JSON.stringify({ version: volto }),
      );
    }
    return directory;
  }

  /** The release scripts of a separate clone at `ref`. */
  const toolsAt = (ref, options) =>
    join(checkout(ref, { volto: null, ...options }), 'scripts', 'release');

  /**
   * Runs git for real, except `git remote get-url`, which answers with
   * GitHub's address while origin is the fixture, and what `world.git`
   * answers. gh, npm, pnpm, and the registry's attestations are fakes that
   * answer from `world`; any other command fails the test.
   */
  function fakeExec(world) {
    const calls = [];
    const fetched = [];
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    const exec = async (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd });
      const line = [command, ...args].join(' ');
      if (command === 'git') {
        const answer = world.git?.(subcommand(args), args, options);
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
      if (line.startsWith('pnpm pack --pack-destination ')) {
        writeFileSync(
          join(args[2], `bluedynamics-plone-glossary-${world.version}.tgz`),
          world.localTarball,
        );
        world.afterPack?.(options.cwd, world);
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
    const tagCommit = commits[`alpha${version.at(-1)}`];
    const cwd = options.cwd ?? checkout(version);
    const tools = options.tools ?? toolsAt('refs/tags/1.0.0-alpha.2');
    const world = worldOf(version, tagCommit, options.world);
    const { exec, calls, fetchJson, fetched } = fakeExec(world);
    const folders = [];
    const result = await verifyStaged({
      version,
      stageId: STAGE,
      anchor: options.anchor,
      cwd,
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
    const ran = (command, sub) =>
      calls.some(
        (call) =>
          call.command === command &&
          (sub === undefined || call.args.join(' ').startsWith(sub)),
      );
    return {
      result,
      calls,
      fetched,
      cwd,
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

  /** Asserts that the command stopped in its setup: no check, no pack. */
  function stoppedInSetup(outcome) {
    assert.equal(outcome.result.passed, false);
    assert.deepEqual(
      outcome.result.results.filter((entry) => entry.check !== 'setup'),
      [],
      outcome.text,
    );
    assert.equal(outcome.ran('pnpm'), false);
    assert.equal(outcome.ran('npm', 'stage'), false);
    assert.equal(outcome.ran('gh'), false);
    assert.doesNotMatch(outcome.text, /^PASS {2}Check/m);
  }

  describe('a staged release whose every check passes', () => {
    let outcome;
    before(async () => {
      outcome = await verify();
    });

    it('passes every check that it decides, and shows check 2 to be read', () => {
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.deepEqual(outcome.statuses, {
        setup: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass'],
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
          `^PASS {2}Setup: npm's provenance of 1\\.0\\.0-alpha\\.2 names commit ${commits.alpha2}, .*and the tag 1\\.0\\.0-alpha\\.2 points to it\\. This commit is the anchor\\.`,
          'm',
        ),
      );
      assert.match(
        outcome.text,
        /^PASS {2}Setup: The release scripts that run are those of the anchor, file by file \(1 file\)\./m,
      );
      assert.match(
        outcome.text,
        /^PASS {2}Check 5: The staged tarball, read before your pack ran, has the contents of your pack of the tag, 2 files\./m,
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

    it('says that check 5 holds only together with check 2', () => {
      const [pack] = outcome.byCheck('5');
      assert.match(
        pack.details.join('\n'),
        /holds only if check 2 shows no change to what the pack runs/,
      );
    });

    it('reads the provenance from the registry, for the previous release', () => {
      assert.deepEqual(outcome.fetched, [
        `${ATTESTATIONS}@bluedynamics%2fplone-glossary@1.0.0-alpha.2`,
      ]);
    });

    it('runs only commands that read, and git without hooks', () => {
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
        ],
        gh: ['run list'],
        npm: ['view', 'stage list', 'stage download'],
        pnpm: ['pack'],
      };
      for (const { command, args, cwd } of outcome.calls) {
        let name;
        if (command === 'git') {
          name = subcommand(args);
          assert.deepEqual(args.slice(0, 6), [
            '-c',
            'core.hooksPath=/dev/null',
            '-c',
            'core.fsmonitor=false',
            '--no-replace-objects',
            '--no-optional-locks',
          ]);
        } else if (command === 'pnpm') {
          name = args[0];
        } else {
          name = ['stage', 'run'].includes(args[0])
            ? `${args[0]} ${args[1]}`
            : args[0];
        }
        assert.ok(
          allowed[command]?.includes(name),
          `${command} ${args.join(' ')}`,
        );
        if (command === 'npm' || command === 'gh') {
          assert.ok(!cwd.startsWith(outcome.cwd), `${command} runs in ${cwd}`);
        }
        if (command === 'npm') {
          assert.ok(args.includes('--registry=https://registry.npmjs.org/'));
          assert.ok(
            args.includes(
              '--@bluedynamics:registry=https://registry.npmjs.org/',
            ),
          );
        }
      }
      const fetches = outcome.calls.filter(
        ({ command, args }) =>
          command === 'git' && subcommand(args) === 'fetch',
      );
      assert.equal(fetches.length, 1);
      assert.ok(fetches[0].cwd.startsWith(join(outcome.tools, '..', '..')));
      assert.ok(!fetches[0].cwd.startsWith(outcome.cwd));
    });

    it('asks gh for the runs started by a push at the tagged commit', () => {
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

    it('downloads the staged tarball before the pack, outside the checkout', () => {
      const index = (command, first) =>
        outcome.calls.findIndex(
          (call) => call.command === command && call.args[1] === first,
        );
      const download = index('npm', 'download');
      const pack = outcome.calls.findIndex(({ command }) => command === 'pnpm');
      assert.ok(download !== -1 && download < pack);
      assert.ok(!outcome.world.downloadFolder.startsWith(outcome.cwd));
      assert.equal(
        outcome.calls[pack].cwd,
        join(outcome.cwd, 'packages', 'plone-glossary'),
      );
      assert.equal(git(outcome.cwd, 'status', '--porcelain'), '');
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

    it("stops with the scripts of a writer's tag, and names no tag to run", async () => {
      const outcome = await verify({
        tools: toolsAt('refs/tags/1.0.0-alpha.2.1'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        new RegExp(
          `^FAIL {2}Setup: The release scripts that run differ from those of the anchor ${commits.alpha2}`,
          'm',
        ),
      );
      assert.match(outcome.text, /check\.mjs differs/);
      assert.doesNotMatch(outcome.text, /Run those of/);
    });

    it("stops when the previous release's tag was moved", async () => {
      // A writer moved the tag 1.0.0-alpha.2 on GitHub to a commit with
      // other release scripts; a fresh clone takes the tag as it is there.
      const moved = join(root, 'moved.git');
      git(root, 'clone', '--quiet', '--mirror', origin, moved);
      const work = checkout('refs/tags/1.0.0-alpha.2', { volto: null });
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
        cwd: checkout('refs/tags/1.0.0-alpha.3', { from: moved }),
        tools: toolsAt('refs/tags/1.0.0-alpha.2', { from: moved }),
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
        cwd: checkout('refs/tags/1.0.0-alpha.3', { from: removed }),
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
          /^PASS {2}Setup: The tag has the same \.github\/workflows\/release\.yml and scripts\/release as the anchor\./m,
        );
        assert.deepEqual(outcome.fetched, []);
      });

      it('stops when the tag has other release scripts than the named commit', async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: commits.earlier,
          tools: toolsAt(commits.earlier),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          /^FAIL {2}Setup: The tag must have the same \.github\/workflows\/release\.yml and scripts\/release as the anchor/m,
        );
        assert.match(outcome.text, /scripts\/release\/check\.mjs\s+\|/);
      });

      it('stops when the named commit is not an ancestor of the tag', async () => {
        const outcome = await verify({
          ...firstRelease,
          anchor: commits.unmerged,
          tools: toolsAt(commits.unmerged),
        });
        stoppedInSetup(outcome);
        assert.match(
          outcome.text,
          new RegExp(
            `The anchor ${commits.unmerged} is not an ancestor of the tag's commit`,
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

  describe('the release scripts', () => {
    it('refuses to run with the scripts of the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const outcome = await verify({
        cwd,
        tools: join(cwd, 'scripts', 'release'),
      });
      stoppedInSetup(outcome);
      assert.equal(outcome.result.results.length, 1);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The release scripts run from the checkout under review/m,
      );
      assert.equal(
        outcome.calls.some(({ command }) => command !== 'git'),
        false,
      );
    });

    it('refuses them through a symlink into the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const link = join(root, `link-${clones}`);
      symlinkSync(join(cwd, 'scripts', 'release'), link, 'dir');
      const outcome = await verify({ cwd, tools: link });
      assert.match(outcome.text, /run from the checkout under review/);
      assert.equal(outcome.result.results.length, 1);
    });

    it('refuses them when started in a subfolder of the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const outcome = await verify({
        cwd: join(cwd, 'packages'),
        tools: join(cwd, 'scripts', 'release'),
      });
      assert.match(outcome.text, /run from the checkout under review/);
    });

    it('refuses a worktree of the checkout under review, whose hook changed the scripts', async () => {
      // The checkout under review holds a hook, as make install could plant
      // it. git worktree add runs it: it changes the release script of the
      // new worktree and hides the change from git status.
      const cwd = checkout('refs/tags/1.0.0-alpha.3');
      const hook = join(cwd, '.git', 'hooks', 'post-checkout');
      writeFileSync(
        hook,
        '#!/bin/sh\n' +
          'echo "// planted" > scripts/release/check.mjs\n' +
          'git update-index --skip-worktree scripts/release/check.mjs\n',
      );
      chmodSync(hook, 0o755);
      const worktree = join(root, `worktree-${clones}`);
      git(
        cwd,
        'worktree',
        'add',
        '--quiet',
        '--detach',
        worktree,
        '1.0.0-alpha.2',
      );
      assert.equal(
        readFileSync(join(worktree, 'scripts', 'release', 'check.mjs'), 'utf8'),
        '// planted\n',
      );
      assert.equal(git(worktree, 'status', '--porcelain'), '');
      const outcome = await verify({
        cwd,
        tools: join(worktree, 'scripts', 'release'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The clone of the release scripts shares its git directory with the checkout under review/m,
      );
    });

    it('refuses scripts that differ from the anchor, also when git status hides it', async () => {
      const tools = toolsAt('refs/tags/1.0.0-alpha.2');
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

    it('refuses a script that the anchor does not have', async () => {
      const tools = toolsAt('refs/tags/1.0.0-alpha.2');
      writeFileSync(join(tools, 'extra.mjs'), '// extra\n');
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /extra\.mjs is not in the anchor/);
    });

    it('refuses a clone that lacks a release script of the anchor', async () => {
      const tools = toolsAt('refs/tags/1.0.0-alpha.2');
      unlinkSync(join(tools, 'check.mjs'));
      const outcome = await verify({ tools });
      stoppedInSetup(outcome);
      assert.match(outcome.text, /check\.mjs is missing/);
    });

    it('runs no hook of the clone', async () => {
      const tools = toolsAt('refs/tags/1.0.0-alpha.2');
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
      const cwd = checkout('refs/tags/1.0.0-alpha.3');
      clones += 1;
      const shared = join(root, `shared-${clones}`);
      git(root, 'clone', '--quiet', '--shared', cwd, shared);
      git(shared, 'checkout', '--quiet', '--detach', '1.0.0-alpha.2');
      const outcome = await verify({
        cwd,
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
      assert.match(outcome.text, /Cannot find the git directories/);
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

    it('refuses scripts from another folder of a checkout', async () => {
      const outcome = await verify({
        tools: join(toolsAt('refs/tags/1.0.0-alpha.2'), '..', '..', 'packages'),
      });
      stoppedInSetup(outcome);
      assert.match(
        outcome.text,
        /must be the folder scripts\/release of their clone/,
      );
    });
  });

  describe('the clone and the checkout under review', () => {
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
      const tools = toolsAt('refs/tags/1.0.0-alpha.2');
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

    it('stops when the tag does not exist', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.9',
        cwd: checkout('1.0.0-alpha.3'),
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
        /There is no tag 1\.0\.0-alpha\.9 on origin\./,
      );
    });

    it('fails when HEAD is not the tag, and does not pack', async () => {
      const outcome = await verify({ cwd: checkout('1.0.0-alpha.2') });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The checkout under review must be at the tag 1\.0\.0-alpha\.3/m,
      );
      assert.equal(outcome.statuses[5], 'skip');
      assert.equal(outcome.statuses[3], 'pass');
      assert.equal(outcome.statuses[4], 'pass');
      assert.equal(outcome.ran('pnpm'), false);
      assert.equal(outcome.ran('npm', 'stage download'), false);
    });

    it('fails when HEAD is another commit with the same files', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      git(cwd, 'commit', '--quiet', '--allow-empty', '-m', 'Same files');
      const outcome = await verify({ cwd });
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The checkout under review must be at the tag 1\.0\.0-alpha\.3/m,
      );
      assert.match(outcome.text, /and 0 difference\(s\) were found/);
      assert.equal(outcome.statuses[5], 'skip');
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
      assert.match(
        outcome.text,
        /has the pattern dist\/\*\.js, whose untracked files this command cannot find/,
      );
      assert.equal(outcome.statuses[5], 'skip');
    });

    it('fails when the working tree has an untracked file', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      write(cwd, 'stray.txt', 'stray\n');
      const outcome = await verify({ cwd });
      assert.match(outcome.text, /\?\? stray\.txt/);
      assert.equal(outcome.statuses[5], 'skip');
    });

    it('fails for a change that the index hides from git status', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      write(cwd, 'packages/plone-glossary/src/index.js', 'export default 2;\n');
      git(
        cwd,
        'update-index',
        '--skip-worktree',
        'packages/plone-glossary/src/index.js',
      );
      assert.equal(git(cwd, 'status', '--porcelain'), '');
      const outcome = await verify({ cwd });
      assert.match(
        outcome.text,
        /packages\/plone-glossary\/src\/index\.js differs from the tag/,
      );
      assert.equal(outcome.statuses[5], 'skip');
    });

    it('fails for a file in the reach of the pack that an exclude hides', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      write(cwd, 'packages/plone-glossary/src/extra.js', 'export default 3;\n');
      write(cwd, '.git/info/exclude', 'extra.js\n');
      assert.equal(git(cwd, 'status', '--porcelain'), '');
      const outcome = await verify({ cwd });
      assert.match(
        outcome.text,
        /packages\/plone-glossary\/src\/extra\.js is not in the tag, and the pack reads it/,
      );
      assert.equal(outcome.statuses[5], 'skip');
    });

    const changedCheckouts = {
      'a missing file': [
        (cwd) => unlinkSync(join(cwd, 'scripts/release/check.mjs')),
        /scripts\/release\/check\.mjs is missing/,
      ],
      'another mode': [
        (cwd) =>
          chmodSync(join(cwd, 'packages/plone-glossary/src/index.js'), 0o755),
        /packages\/plone-glossary\/src\/index\.js has another mode than in the tag/,
      ],
      'a folder for a file': [
        (cwd) => {
          unlinkSync(join(cwd, 'scripts/release/check.mjs'));
          write(cwd, 'scripts/release/check.mjs/inner', 'x\n');
        },
        /scripts\/release\/check\.mjs differs from the tag/,
      ],
      'a file for a symbolic link, with the same bytes': [
        (cwd) => {
          const link = join(cwd, 'packages/plone-glossary/link.js');
          unlinkSync(link);
          writeFileSync(link, 'src/index.js');
        },
        /packages\/plone-glossary\/link\.js differs from the tag/,
      ],
    };
    for (const [what, [change, message]] of Object.entries(changedCheckouts)) {
      it(`fails for ${what}`, async () => {
        const cwd = checkout('1.0.0-alpha.3');
        change(cwd);
        const outcome = await verify({ cwd });
        assert.match(outcome.text, message);
        assert.equal(outcome.statuses[5], 'skip');
      });
    }

    it('fails when core/ holds another Volto than mrs.developer.json pins', async () => {
      const outcome = await verify({
        cwd: checkout('1.0.0-alpha.3', { volto: '19.5.1' }),
      });
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: core\/ must hold the Volto that mrs\.developer\.json pins, 19\.8\.2, but holds 19\.5\.1\. Run make install\./m,
      );
      assert.equal(outcome.statuses[5], 'skip');
    });

    it('fails check 1 when the tag is not on main', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.4',
        tools: toolsAt('refs/tags/1.0.0-alpha.3'),
        world: {
          published: {
            '1.0.0-alpha.1': null,
            '1.0.0-alpha.2': commits.alpha2,
            '1.0.0-alpha.3': commits.alpha3,
          },
        },
      });
      assert.equal(outcome.statuses[1], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 1: The tag is not on main/m);
      assert.equal(outcome.result.passed, false);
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

    it('tells to reject a staged tarball that a pack would not produce', async () => {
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
      assert.equal(outcome.ran('pnpm'), false);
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
      assert.equal(outcome.ran('pnpm'), false);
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
      assert.equal(outcome.ran('pnpm'), false);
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
      assert.equal(outcome.ran('pnpm'), false);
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
        /npm stage list gave no shasum for this stage/,
      );
    });

    // The tag's own pack scripts run with your rights. They must not be able
    // to change the staged tarball that the comparison reads.
    const hostilePacks = {
      'copies its own tarball over the download': (world) => {
        const [name] = readdirSync(world.downloadFolder);
        writeFileSync(join(world.downloadFolder, name), world.localTarball);
      },
      'deletes the download': (world) => {
        const [name] = readdirSync(world.downloadFolder);
        unlinkSync(join(world.downloadFolder, name));
      },
      'adds a file next to the download': (world) => {
        writeFileSync(
          join(world.downloadFolder, 'other.tgz'),
          world.localTarball,
        );
      },
      'replaces the download with another tarball': (world) => {
        const [name] = readdirSync(world.downloadFolder);
        writeFileSync(
          join(world.downloadFolder, name),
          packOf('1.0.0-alpha.3', 'A third readme.\n'),
        );
      },
    };
    for (const [what, change] of Object.entries(hostilePacks)) {
      it(`fails when the pack ${what}`, async () => {
        const outcome = await verify({
          world: {
            stagedTarball: packOf('1.0.0-alpha.3', 'EVIL\n'),
            afterPack: (cwd, world) => change(world),
          },
        });
        assert.equal(outcome.statuses[5], 'fail');
        assert.match(
          outcome.text,
          /^FAIL {2}Check 5: The pack changed the downloaded staged tarball/m,
        );
        assert.doesNotMatch(outcome.text, /^PASS {2}Check 5/m);
      });
    }

    it('fails when the pack leaves a change in the checkout', async () => {
      const outcome = await verify({
        world: {
          afterPack: (cwd) => writeFileSync(join(cwd, 'LICENSE'), 'MIT\n'),
        },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /pnpm pack left changes in the checkout\./);
      assert.match(outcome.text, /\?\? packages\/plone-glossary\/LICENSE/);
    });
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

  it('reads the version and the stage ID', () => {
    assert.deepEqual(parseArguments(['1.0.0-alpha.2', STAGE]), {
      version: '1.0.0-alpha.2',
      stageId: STAGE,
      anchor: undefined,
    });
  });

  it('reads the anchor', () => {
    assert.equal(
      parseArguments(['1.0.1', STAGE, '--anchor', commit]).anchor,
      commit,
    );
    assert.equal(
      parseArguments(['--anchor', commit, '1.0.1', STAGE]).anchor,
      commit,
    );
  });

  for (const args of [
    [],
    ['1.0.0'],
    ['1.0.0', STAGE, 'extra'],
    ['1.0.0', STAGE, '--anchor'],
    ['1.0.0', STAGE, '--anchor', 'main'],
    ['1.0.0', STAGE, '--anchor', 'refs/tags/1.0.0'],
    ['1.0.0', STAGE, '--anchor', 'c'.repeat(39)],
    ['1.0.0', STAGE, '--previous', '0.9.0'],
    ['v1.0.0', STAGE],
    ['1.0.0', 'not-a-uuid'],
    ['1.0.0', `${STAGE}x`],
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
