import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { tarball } from './fixtures.mjs';
import {
  PACK_INPUTS,
  UsageError,
  evaluateRuns,
  evaluateStaged,
  format,
  parseArguments,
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
const VOLTO = '19.8.2';

function write(root, path, content) {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), content);
}

function release(repository, version, files = {}) {
  for (const [path, content] of Object.entries({
    'package.json': JSON.stringify({ name: 'dev', version }),
    'packages/plone-glossary/package.json': JSON.stringify({
      name: '@bluedynamics/plone-glossary',
      version,
    }),
    ...files,
  })) {
    write(repository, path, content);
  }
  git(repository, 'add', '--all');
  git(repository, 'commit', '--quiet', '-m', `Release ${version}`);
  git(repository, 'tag', '-a', '-m', version, version);
  return git(repository, 'rev-parse', 'HEAD');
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

describe('verify-staged', () => {
  let root;
  let origin;
  const commits = {};

  // The history of origin's main: alpha.1 without release scripts, the
  // reviewed commit that adds them, alpha.2 (the first release through the
  // workflow), alpha.3 with a changed release script, and alpha.4 on a side
  // branch. A second side branch holds a commit with the release scripts of
  // alpha.2 that is not on main.
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'verify-staged-test-'));
    origin = join(root, 'origin');
    git(root, 'init', '--quiet', '--initial-branch=main', origin);
    commits.alpha1 = release(origin, '1.0.0-alpha.1', {
      '.gitignore': '/core\n',
      'mrs.developer.json': JSON.stringify({ core: { tag: VOLTO } }),
    });
    write(origin, 'scripts/release/check.mjs', '// one\n');
    write(origin, '.github/workflows/release.yml', 'name: Release\n');
    git(origin, 'add', '--all');
    git(origin, 'commit', '--quiet', '-m', 'Add the release workflow');
    commits.reviewed = git(origin, 'rev-parse', 'HEAD');
    commits.alpha2 = release(origin, '1.0.0-alpha.2');
    commits.alpha3 = release(origin, '1.0.0-alpha.3', {
      'scripts/release/check.mjs': '// two\n',
    });
    git(origin, 'switch', '--quiet', '--create', 'side');
    commits.alpha4 = release(origin, '1.0.0-alpha.4');
    git(origin, 'switch', '--quiet', '--create', 'unmerged', '1.0.0-alpha.2');
    write(origin, 'NOTES.md', 'Not merged.\n');
    git(origin, 'add', '--all');
    git(origin, 'commit', '--quiet', '-m', 'Not merged');
    commits.unmerged = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'switch', '--quiet', 'main');
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  let clones = 0;
  /** A clone of origin, detached at `ref`, with Volto in core/ as make install leaves it. */
  function checkout(ref, volto = VOLTO) {
    clones += 1;
    const directory = join(root, `clone-${clones}`);
    git(root, 'clone', '--quiet', origin, directory);
    git(directory, 'checkout', '--quiet', '--detach', ref);
    write(
      directory,
      'core/packages/volto/package.json',
      JSON.stringify({ version: volto }),
    );
    return directory;
  }

  /**
   * Runs git for real, except `git remote get-url`, which answers with
   * GitHub's address while origin is the fixture. gh, npm, and pnpm are
   * fakes that answer from `world`; any other command fails the test.
   */
  function fakeExec(world) {
    const calls = [];
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    const exec = async (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd });
      const line = [command, ...args].join(' ');
      if (command === 'git') {
        if (args[0] === 'remote' && args[1] === 'get-url') {
          return ok(`${world.origin}\n`);
        }
        return run(command, args, options);
      }
      if (line.startsWith('gh run list ')) {
        return world.gh ?? ok(JSON.stringify(world.runs));
      }
      if (line.startsWith('npm view ')) {
        return ok(JSON.stringify(world.view));
      }
      if (line.startsWith('npm stage list ')) {
        return world.stageList ?? ok(JSON.stringify(world.staged));
      }
      if (line.startsWith('npm stage download ')) {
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
        world.afterPack?.(options.cwd);
        return ok();
      }
      throw new Error(`An unexpected command: ${line}`);
    };
    return { exec, calls };
  }

  /** The registry, GitHub, and the tarballs of a release of `version`. */
  function worldOf(version, tagCommit, changes = {}) {
    return {
      version,
      origin: GITHUB,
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
      view: {
        versions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1'],
        'dist-tags': { latest: '1.0.0-alpha.1' },
      },
      staged: [
        {
          id: STAGE,
          packageName: '@bluedynamics/plone-glossary',
          version,
          tag: 'latest',
        },
      ],
      stagedTarball: packOf(version),
      localTarball: packOf(version),
      ...changes,
    };
  }

  /** Runs the command for alpha.3, or as `options` say. */
  async function verify(options = {}) {
    const version = options.version ?? '1.0.0-alpha.3';
    const tagCommit = commits[`alpha${version.at(-1)}`];
    const cwd = options.cwd ?? checkout(version);
    const tools =
      options.tools ?? join(checkout(commits.alpha2), 'scripts', 'release');
    const world = worldOf(version, tagCommit, options.world);
    const { exec, calls } = fakeExec(world);
    const folder = mkdtempSync(join(root, 'folder-'));
    const result = await verifyStaged({
      version,
      stageId: STAGE,
      previous: options.previous,
      cwd,
      toolsDir: tools,
      exec,
      makeFolder: () => folder,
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
    return { result, calls, cwd, folder, statuses, text, tagCommit, byCheck };
  }

  describe('a staged release whose every check passes', () => {
    let outcome;
    before(async () => {
      outcome = await verify();
    });

    it('passes every check that it decides, and shows check 2 to be read', () => {
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.deepEqual(outcome.statuses, {
        setup: ['pass', 'pass', 'pass', 'pass', 'pass'],
        1: 'pass',
        2: 'read',
        3: 'pass',
        4: 'pass',
        5: 'pass',
      });
      assert.match(
        outcome.text,
        /^PASS {2}Setup: The release scripts are those of the previous release, 1\.0\.0-alpha\.2\.$/m,
      );
      assert.match(
        outcome.text,
        /^PASS {2}Check 5: The staged tarball has the contents of your pack of the tag, 2 files\./m,
      );
      assert.match(
        outcome.text,
        /Every check that this command decides passed\. Check 2 is yours/,
      );
      assert.match(
        outcome.text,
        new RegExp(`The tarballs of this run are in ${outcome.folder}\\.`),
      );
    });

    it('prints the diff of what the pack job runs or reads, and never passes it', () => {
      const [diff] = outcome.byCheck('2');
      assert.equal(diff.status, 'read');
      assert.match(
        diff.title,
        /changed since 1\.0\.0-alpha\.2\. This command does not judge it\./,
      );
      assert.match(
        diff.details.join('\n'),
        /scripts\/release\/check\.mjs\s+\|\s+2 \+-/,
      );
      assert.match(diff.details.join('\n'), /package\.json/);
      assert.match(outcome.text, /^READ {2}Check 2: /m);
      assert.doesNotMatch(outcome.text, /^PASS {2}Check 2/m);
    });

    it('runs only commands that read, and npm and gh outside the checkout', () => {
      const allowed = {
        git: [
          'rev-parse',
          'status',
          'remote',
          'fetch',
          'for-each-ref',
          'ls-tree',
          'merge-base',
          'diff',
        ],
        gh: ['run list'],
        npm: ['view', 'stage list', 'stage download'],
        pnpm: ['pack'],
      };
      for (const { command, args, cwd } of outcome.calls) {
        const name =
          command === 'git' || command === 'pnpm'
            ? args[0]
            : args[0] === 'stage' || args[0] === 'run'
              ? `${args[0]} ${args[1]}`
              : args[0];
        assert.ok(
          allowed[command]?.includes(name),
          `${command} ${args.join(' ')}`,
        );
        if (command === 'npm' || command === 'gh') {
          assert.ok(
            cwd.startsWith(outcome.folder),
            `${command} runs in ${cwd}`,
          );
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
      const fetches = outcome.calls.filter(({ args }) => args[0] === 'fetch');
      assert.deepEqual(
        fetches.map(({ args }) => args),
        [['fetch', 'origin', '--tags']],
      );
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

    it('packs the checkout under review, and leaves it clean', () => {
      const [pack] = outcome.calls.filter(({ command }) => command === 'pnpm');
      assert.equal(pack.cwd, join(outcome.cwd, 'packages', 'plone-glossary'));
      assert.equal(git(outcome.cwd, 'status', '--porcelain'), '');
    });
  });

  describe('the release scripts', () => {
    it('refuses to run with the scripts of the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const outcome = await verify({
        cwd,
        tools: join(cwd, 'scripts', 'release'),
      });
      assert.equal(outcome.result.passed, false);
      assert.equal(outcome.result.results.length, 1);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The release scripts come from the checkout under review/m,
      );
      assert.deepEqual(
        outcome.calls
          .filter(({ command }) => command !== 'git')
          .map(({ command }) => command),
        [],
      );
    });

    it('refuses them through a symlink into the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const link = join(root, `link-${clones}`);
      symlinkSync(join(cwd, 'scripts', 'release'), link, 'dir');
      const outcome = await verify({ cwd, tools: link });
      assert.match(
        outcome.text,
        /The release scripts come from the checkout under review/,
      );
      assert.equal(outcome.result.results.length, 1);
    });

    it('refuses them when started in a subfolder of the checkout under review', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      const outcome = await verify({
        cwd: join(cwd, 'packages'),
        tools: join(cwd, 'scripts', 'release'),
      });
      assert.match(
        outcome.text,
        /The release scripts come from the checkout under review/,
      );
    });

    it('refuses scripts outside a git checkout', async () => {
      const folder = mkdtempSync(join(tmpdir(), 'verify-staged-tools-'));
      try {
        const outcome = await verify({ tools: folder });
        assert.match(outcome.text, /are not in a git checkout/);
        assert.equal(outcome.result.passed, false);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });

    it('refuses scripts from another folder of a checkout', async () => {
      const outcome = await verify({
        tools: join(checkout(commits.alpha2), 'packages'),
      });
      assert.match(
        outcome.text,
        /must be the committed folder scripts\/release of their checkout/,
      );
      assert.equal(outcome.result.passed, false);
    });

    it('refuses scripts with changes that are not committed', async () => {
      const trusted = checkout(commits.alpha2);
      write(trusted, 'scripts/release/check.mjs', '// changed\n');
      const outcome = await verify({
        tools: join(trusted, 'scripts', 'release'),
      });
      assert.match(
        outcome.text,
        /must be the committed folder scripts\/release/,
      );
      assert.match(outcome.text, /M scripts\/release\/check\.mjs/);
      assert.equal(outcome.result.passed, false);
    });

    it('fails when they do not come from the previous release', async () => {
      const outcome = await verify({
        tools: join(checkout(commits.alpha3), 'scripts', 'release'),
      });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        new RegExp(
          `^FAIL {2}Setup: The release scripts come from commit ${commits.alpha3}, not from the previous release 1\\.0\\.0-alpha\\.2`,
          'm',
        ),
      );
    });

    it('takes them from the reviewed commit for the first release through the workflow', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.2',
        tools: join(checkout(commits.reviewed), 'scripts', 'release'),
      });
      assert.equal(outcome.result.passed, true, outcome.text);
      assert.match(
        outcome.text,
        /1\.0\.0-alpha\.1 has no release scripts, so this is the first release through the workflow\. The release scripts are those of/,
      );
      assert.match(
        outcome.byCheck('2')[0].details.join('\n'),
        /scripts\/release\/check\.mjs/,
      );
    });

    it('fails the first release when the tag has other release scripts than the reviewed commit', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.2',
        tools: join(checkout(commits.alpha3), 'scripts', 'release'),
      });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: 1\.0\.0-alpha\.1 has no release scripts/m,
      );
      assert.match(outcome.text, /scripts\/release\/check\.mjs\s+\|\s+2 \+-/);
    });

    it('fails the first release when the reviewed commit is not on main', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.2',
        tools: join(checkout(commits.unmerged), 'scripts', 'release'),
      });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        new RegExp(`Commit ${commits.unmerged} is not on main\\.`),
      );
    });

    it('compares with the release that --previous names', async () => {
      const outcome = await verify({
        previous: '1.0.0-alpha.1',
        tools: join(checkout(commits.reviewed), 'scripts', 'release'),
      });
      assert.match(
        outcome.byCheck('2')[0].title,
        /changed since 1\.0\.0-alpha\.1\./,
      );
    });

    it('fails when --previous names no release below the version', async () => {
      const outcome = await verify({ previous: '1.0.0-alpha.3' });
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: 1\.0\.0-alpha\.3 is not a release tag below 1\.0\.0-alpha\.3\./m,
      );
      assert.match(
        outcome.text,
        /^SKIP {2}Check 2: Not shown: there is no previous release/m,
      );
      assert.equal(outcome.result.passed, false);
    });
  });

  describe('the checkout under review', () => {
    it('stops when origin is not the repository', async () => {
      const outcome = await verify({
        world: { origin: 'git@github.com:someone/plone-glossary.git' },
      });
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: origin must be github\.com\/bluedynamics\/plone-glossary/m,
      );
      assert.equal(
        outcome.calls.some(({ args }) => args[0] === 'fetch'),
        false,
      );
      assert.equal(
        outcome.calls.some(({ command }) => command !== 'git'),
        false,
      );
    });

    it('accepts origin by HTTPS', async () => {
      const outcome = await verify({
        world: { origin: 'https://github.com/bluedynamics/plone-glossary' },
      });
      assert.equal(outcome.result.passed, true, outcome.text);
    });

    it('stops when a local tag differs from the tag on origin', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      git(cwd, 'tag', '--force', '1.0.0-alpha.3', commits.alpha2);
      git(cwd, 'checkout', '--quiet', '--detach', '1.0.0-alpha.3');
      const outcome = await verify({ cwd });
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: git fetch origin --tags failed/m,
      );
      assert.match(outcome.text, /would clobber existing tag/);
      assert.equal(
        outcome.calls.some(({ command }) => command !== 'git'),
        false,
      );
    });

    it('stops when the tag does not exist', async () => {
      const outcome = await verify({
        version: '1.0.0-alpha.9',
        cwd: checkout('1.0.0-alpha.3'),
      });
      assert.match(
        outcome.text,
        /There is no tag 1\.0\.0-alpha\.9, also not on origin\./,
      );
      assert.equal(outcome.result.passed, false);
    });

    it('fails when HEAD is not the tag, and does not pack', async () => {
      const outcome = await verify({ cwd: checkout('1.0.0-alpha.2') });
      assert.equal(outcome.result.passed, false);
      assert.match(
        outcome.text,
        /^FAIL {2}Setup: The checkout must be at the tag 1\.0\.0-alpha\.3/m,
      );
      assert.equal(outcome.statuses[5], 'skip');
      assert.equal(outcome.statuses[3], 'pass');
      assert.equal(outcome.statuses[4], 'pass');
      assert.equal(
        outcome.calls.some(
          ({ command, args }) => command === 'pnpm' || args[1] === 'download',
        ),
        false,
      );
    });

    it('fails when the working tree has a change', async () => {
      const cwd = checkout('1.0.0-alpha.3');
      write(cwd, 'stray.txt', 'stray\n');
      const outcome = await verify({ cwd });
      assert.match(outcome.text, /git status lists 1 line\(s\)\./);
      assert.match(outcome.text, /\?\? stray\.txt/);
      assert.equal(outcome.statuses[5], 'skip');
    });

    it('fails when core/ holds another Volto than mrs.developer.json pins', async () => {
      const outcome = await verify({
        cwd: checkout('1.0.0-alpha.3', '19.5.1'),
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
        tools: join(checkout(commits.alpha3), 'scripts', 'release'),
      });
      assert.equal(outcome.statuses[1], 'fail');
      assert.match(outcome.text, /^FAIL {2}Check 1: The tag is not on main/m);
      assert.equal(outcome.result.passed, false);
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
      assert.equal(outcome.result.passed, false);
    });

    it('fails check 4 when npm lists no staged version', async () => {
      const outcome = await verify({ world: { staged: [] } });
      assert.equal(outcome.statuses[4], 'fail');
      assert.match(outcome.text, /npm lists 0 staged versions/);
    });

    it('fails check 4 when npm stage list fails', async () => {
      const outcome = await verify({
        world: {
          stageList: { status: 1, stdout: '', stderr: 'npm error code E401' },
        },
      });
      assert.equal(outcome.statuses[4], 'fail');
      assert.match(outcome.text, /npm error code E401/);
      // Only what failed: not the answer of npm view.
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
    });

    it('fails when npm stage download writes another file', async () => {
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
        new RegExp(
          `should be bluedynamics-plone-glossary-1\\.0\\.0-alpha\\.3-${STAGE}\\.tgz alone in .*other-1\\.0\\.0\\.tgz`,
        ),
      );
    });

    it('fails when npm stage download writes a second file', async () => {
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
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /the folder holds: .*extra\.tgz/);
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
    });

    it('fails when the pack leaves a change in the checkout', async () => {
      const outcome = await verify({
        world: { afterPack: (cwd) => write(cwd, 'LICENSE', 'MIT\n') },
      });
      assert.equal(outcome.statuses[5], 'fail');
      assert.match(outcome.text, /pnpm pack left changes in the checkout\./);
      assert.match(outcome.text, /\?\? packages\/plone-glossary\/LICENSE/);
    });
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
  const view = JSON.stringify({
    versions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1', '1.0.0'],
    'dist-tags': { latest: '1.0.0', alpha: '1.0.0-alpha.1' },
  });
  const item = {
    id: STAGE,
    packageName: '@bluedynamics/plone-glossary',
    version: '1.1.0',
    tag: 'latest',
    shasum: 'c'.repeat(40),
  };
  const evaluate = (staged, version = '1.1.0', registry = view) =>
    evaluateStaged(registry, JSON.stringify(staged), { version, stageId });

  it('passes the one staged version under the computed dist-tag', () => {
    const result = evaluate([item]);
    assert.equal(result.status, 'pass', result.title);
    assert.match(result.title, /under the dist-tag latest/);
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

  it('fails another package', () => {
    assert.match(
      evaluate([{ ...item, packageName: '@bluedynamics/other' }]).title,
      /it is of @bluedynamics\/other/,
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

  it('fails when npm view has no dist-tags', () => {
    const result = evaluate(
      [item],
      '1.1.0',
      JSON.stringify({ versions: ['1.0.0'] }),
    );
    assert.equal(result.status, 'fail');
    assert.match(result.title, /cannot be computed from npm view/);
  });

  it('fails an answer of npm stage list that is not a list', () => {
    assert.match(
      evaluateStaged(view, '{}', { version: '1.1.0', stageId }).title,
      /did not answer with a list/,
    );
  });
});

describe('parseArguments', () => {
  it('reads the version and the stage ID', () => {
    assert.deepEqual(parseArguments(['1.0.0-alpha.2', STAGE]), {
      version: '1.0.0-alpha.2',
      stageId: STAGE,
      previous: undefined,
    });
  });

  it('reads the previous release', () => {
    assert.equal(
      parseArguments(['1.0.1', STAGE, '--previous', '1.0.0']).previous,
      '1.0.0',
    );
    assert.equal(
      parseArguments(['--previous', '1.0.0', '1.0.1', STAGE]).previous,
      '1.0.0',
    );
  });

  for (const args of [
    [],
    ['1.0.0'],
    ['1.0.0', STAGE, 'extra'],
    ['1.0.0', STAGE, '--previous'],
    ['v1.0.0', STAGE],
    ['1.0.0', STAGE, '--previous', 'main'],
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

describe('PACK_INPUTS', () => {
  it('lists the paths of check 2 in AGENTS.md', () => {
    assert.deepEqual(PACK_INPUTS, [
      '.github/workflows/release.yml',
      'scripts/release',
      '.pnpmfile.cjs',
      '.npmrc',
      'pnpm-workspace.yaml',
      'pnpm-lock.yaml',
      'mrs.developer.json',
      'package.json',
      'packages/plone-glossary/package.json',
      'packages/plone-glossary/.npmrc',
      'packages/plone-glossary/.npmignore',
      'packages/plone-glossary/.gitignore',
    ]);
  });
});
