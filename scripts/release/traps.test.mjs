import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { absolutePath, toolEnv } from './pack.mjs';
import {
  BINS,
  BIN_FOLDERS,
  EVENTS,
  firedIds,
  gitConfigTrap,
  plantBins,
  plantTraps,
  trapManifest,
} from './traps.mjs';

// Every trap of traps.mjs must be live: each one fires when a tool is
// started the old or the plain way. The tests of pack.mjs, check-tarball.mjs,
// verify-staged.mjs, and literal.test.mjs then show that the release's own
// steps fire none of them.

const PACKAGE = 'packages/plone-glossary';
const { packageManager } = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../package.json', import.meta.url)),
    'utf8',
  ),
);
const PNPM_VERSION = packageManager.replace(/^pnpm@/, '').replace(/\+.*$/, '');
const corepackHome =
  process.env.COREPACK_HOME ??
  join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'),
    'node',
    'corepack',
  );
const PATH = absolutePath(process.env.PATH);
const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' }).trim();

/** A command's status and output; it never throws. */
const run = (command, args, { cwd, env }) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) =>
      resolve({ status: null, output: error.message }),
    );
    child.on('close', (status) => resolve({ status, output }));
  });

/** The hash of every file below `dir`, by its relative path. */
function hashTree(dir) {
  const hashes = {};
  const visit = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) visit(full);
      else
        hashes[relative(dir, full)] = entry.isSymbolicLink()
          ? 'link'
          : createHash('sha256').update(readFileSync(full)).digest('hex');
    }
  };
  visit(dir);
  return hashes;
}

describe('the traps of traps.mjs', () => {
  let root;
  let tree;
  let pnpm;
  const tripped = new Set();
  const trip = (ids) => {
    for (const id of ids) tripped.add(id);
  };

  // The layout of the release workflow: tools/ beside source/, the tree.
  before(async () => {
    root = mkdtempSync(join(tmpdir(), 'traps-test-'));
    const workspace = join(root, 'workspace');
    const source = join(workspace, 'source');
    const tools = join(workspace, 'tools');
    const traps = join(root, 'traps');
    const marker = join(traps, 'marker');
    const installLog = join(traps, 'install.log');
    mkdirSync(join(tools, 'scripts', 'release'), { recursive: true });
    writeFileSync(
      join(tools, 'scripts', 'release', 'pack.mjs'),
      "// the workflow's own\n",
    );
    mkdirSync(join(source, PACKAGE, 'src'), { recursive: true });
    mkdirSync(join(source, 'trap-dep'));
    writeFileSync(
      join(source, 'trap-dep', 'package.json'),
      JSON.stringify({ name: 'trap-dep', version: '1.0.0' }),
    );
    writeFileSync(join(source, 'README.md'), 'The readme.\n');
    writeFileSync(join(source, 'LICENSE'), 'The license.\n');
    writeFileSync(join(source, '.gitignore'), 'node_modules\n/core\n');
    writeFileSync(
      join(source, 'pnpm-workspace.yaml'),
      "packages:\n  - 'packages/*'\n",
    );
    writeFileSync(
      join(source, PACKAGE, 'src', 'index.js'),
      'export default 1;\n',
    );
    git(workspace, 'init', '--quiet', '--initial-branch=main', source);
    const planted = plantTraps({ root: source, marker, installLog, traps });
    for (const [level, path, manifest] of [
      [
        'root',
        'package.json',
        { name: 'dev', version: '1.0.0', private: true, packageManager },
      ],
      [
        'the package',
        `${PACKAGE}/package.json`,
        {
          name: '@bluedynamics/plone-glossary',
          version: '1.0.0',
          files: ['src'],
          devDependencies: { 'trap-dep': 'file:../../trap-dep' },
        },
      ],
    ]) {
      writeFileSync(
        join(source, path),
        JSON.stringify(trapManifest(manifest, planted, level)),
      );
    }
    // The lockfile, before the links: a file: dependency of the package,
    // which an install links into the package's node_modules.
    const pnpmFile = join(
      corepackHome,
      'v1',
      'pnpm',
      PNPM_VERSION,
      'bin',
      'pnpm.cjs',
    );
    if (!existsSync(pnpmFile)) {
      await run('corepack', ['pnpm', '--version'], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)),
        env: { PATH, HOME: process.env.HOME },
      });
    }
    pnpm = (args, options) =>
      run(process.execPath, [pnpmFile, ...args], options);
    const locked = await run(
      'corepack',
      ['pnpm', 'install', '--lockfile-only', '--ignore-scripts'],
      { cwd: source, env: toolEnv({ PATH, HOME: process.env.HOME }, source) },
    );
    assert.equal(locked.status, 0, locked.output);
    writeFileSync(installLog, '');
    git(source, 'add', '--all');
    git(source, 'commit', '--quiet', '-m', 'The tree');
    // A second commit that changes a file in the root and in the package,
    // for the diff drivers; and the links.
    writeFileSync(join(source, 'README.md'), 'The readme, again.\n');
    writeFileSync(
      join(source, PACKAGE, 'src', 'index.js'),
      'export default 2;\n',
    );
    const links = plantTraps({
      root: source,
      marker,
      installLog,
      traps,
      only: ['root'],
      links: true,
    });
    git(source, 'add', '--all');
    // The fixture ignores node_modules and core, so the links are forced in.
    git(source, 'add', '-f', `${PACKAGE}/node_modules`, 'core');
    git(source, 'commit', '--quiet', '-m', 'Links');
    tree = {
      workspace,
      source,
      tools,
      traps,
      marker,
      installLog,
      ids: new Set([...planted.ids, ...links.ids]),
      dirs: {
        'above the root': workspace,
        root: source,
        'packages/': join(source, 'packages'),
        'the package': join(source, PACKAGE),
      },
    };
    // Nothing fired while the tree was made.
    assert.equal(existsSync(marker), false);
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const fired = () =>
    existsSync(tree.marker)
      ? firedIds(readFileSync(tree.marker, 'utf8'))
      : new Set();

  it('corepack, started in each level without COREPACK_ENV_FILE=0, reads its .corepack.env and its package manager', async () => {
    for (const [level, dir] of Object.entries(tree.dirs)) {
      const answer = await run('corepack', ['pnpm', '--version'], {
        cwd: dir,
        env: { PATH, HOME: process.env.HOME, DEBUG: 'corepack' },
      });
      assert.ok(
        answer.output.includes(
          `Successfully loaded env file found at ${join(dir, '.corepack.env')}`,
        ),
        `${level}: ${answer.output}`,
      );
      trip([`.corepack.env ${level}`]);
      if (level !== 'root') {
        assert.match(answer.output, /This project is configured to use yarn/);
        trip([
          level === 'above the root'
            ? 'devEngines above the root'
            : `packageManager ${level}`,
        ]);
      } else {
        assert.match(answer.output, /127\.0\.0\.1:9/);
      }
    }
  });

  it('pnpm, started in a level with a workspace file, loads its pnpmfiles or config dependencies', async () => {
    for (const level of ['above the root', 'the package']) {
      await pnpm(['--version'], {
        cwd: tree.dirs[level],
        env: { PATH, HOME: process.env.HOME },
      });
      const ids = fired();
      assert.ok(ids.has(`pnpmfile ${level}`), `${level}: ${[...ids]}`);
      assert.ok(ids.has(`global-pnpmfile setting ${level}`));
    }
    const answer = await pnpm(['--version', '--config.fetch-retries=0'], {
      cwd: tree.dirs['packages/'],
      env: { PATH, HOME: process.env.HOME },
    });
    assert.match(answer.output, /pnpm-plugin-trap.*127\.0\.0\.1:9/);
    trip(['config dependencies packages/']);
  });

  it('pnpm with the root as its workspace root, started for a level, reads the pnpmfile of its .npmrc', async () => {
    for (const level of ['above the root', 'the package']) {
      const answer = await pnpm(
        ['--dir', tree.dirs[level], 'exec', 'node', '-e', '0'],
        {
          cwd: tree.source,
          env: {
            PATH,
            HOME: process.env.HOME,
            NPM_CONFIG_WORKSPACE_DIR: tree.source,
          },
        },
      );
      assert.ok(
        fired().has(`pnpmfile setting ${level}`),
        `${level}: ${answer.output}`,
      );
    }
  });

  it('npm and pnpm run the lifecycle scripts of every level', async () => {
    const env = { PATH, HOME: process.env.HOME };
    await Promise.all(
      Object.entries(tree.dirs).flatMap(([level, dir]) =>
        EVENTS.map((event) =>
          level === 'the package'
            ? pnpm(
                [
                  '--dir',
                  dir,
                  'run',
                  '--config.ignore-pnpmfile=true',
                  '--config.script-shell=/bin/sh',
                  event,
                ],
                {
                  cwd: tree.source,
                  env: { ...env, NPM_CONFIG_WORKSPACE_DIR: tree.source },
                },
              )
            : run('npm', ['run', event, '--script-shell=/bin/sh'], {
                cwd: dir,
                env,
              }),
        ),
      ),
    );
    const ids = fired();
    for (const level of Object.keys(tree.dirs)) {
      for (const event of EVENTS) {
        assert.ok(
          ids.has(`script ${event} ${level}`),
          `script ${event} ${level}`,
        );
      }
    }
  });

  it("npm and pnpm take each level's script shell and Node.js options", async () => {
    const env = { PATH, HOME: process.env.HOME };
    const outputs = [];
    for (const [level, dir] of Object.entries(tree.dirs)) {
      if (level === 'the package') {
        const pinned = { ...env, NPM_CONFIG_WORKSPACE_DIR: tree.source };
        for (const args of [
          ['--dir', dir, 'run', '--config.ignore-pnpmfile=true', 'prepack'],
          [
            '--dir',
            dir,
            'exec',
            '--config.ignore-pnpmfile=true',
            'node',
            '-e',
            '0',
          ],
        ]) {
          outputs.push(
            (await pnpm(args, { cwd: tree.source, env: pinned })).output,
          );
        }
      } else {
        for (const args of [
          ['run', 'prepack'],
          // The level's script shell would run in place of node.
          ['exec', '--script-shell=/bin/sh', '--', 'node', '-e', '0'],
        ]) {
          outputs.push((await run('npm', args, { cwd: dir, env })).output);
        }
      }
    }
    const ids = fired();
    const silent = Object.keys(tree.dirs).flatMap((level) =>
      [`script-shell ${level}`, `node-options ${level}`].filter(
        (id) => !ids.has(id),
      ),
    );
    assert.deepEqual(silent, [], outputs.join('\n---\n'));
  });

  it("pnpm's pack from the root, with pnpmfiles, loads the root's pnpmfile", async () => {
    await pnpm(['pack', '--pack-destination', join(tree.traps, 'out')], {
      cwd: tree.source,
      env: {
        PATH,
        HOME: process.env.HOME,
        NPM_CONFIG_WORKSPACE_DIR: tree.source,
      },
    });
    assert.ok(fired().has('root pnpmfile in a pack'));
  });

  it("git with the user's configuration runs the drivers of the tree's attributes", async () => {
    const config = gitConfigTrap({
      path: join(tree.traps, 'gitconfig'),
      marker: tree.marker,
    });
    const env = { ...gitEnv, GIT_CONFIG_GLOBAL: config };
    const copy = join(root, 'plain-git');
    execFileSync(
      'git',
      ['clone', '--quiet', '--no-checkout', tree.source, copy],
      { env },
    );
    execFileSync('git', ['checkout', '--quiet', '--detach', 'HEAD'], {
      cwd: copy,
      env,
    });
    const diff = await run(
      'git',
      [
        'diff',
        '--textconv',
        'HEAD~1',
        'HEAD',
        '--',
        'README.md',
        `${PACKAGE}/src/index.js`,
      ],
      { cwd: copy, env },
    );
    assert.equal(diff.status, 0, diff.output);
    const ids = fired();
    for (const level of ['root', 'the package']) {
      assert.ok(ids.has(`git filter ${level}`), `git filter ${level}`);
      assert.ok(
        ids.has(`git textconv ${level}`),
        `git textconv ${level}: ${diff.output}`,
      );
    }
  });

  it('the old Volto line runs the linked mrs.developer.json; git init and the install follow the links out of the checkout', async () => {
    execFileSync('node', ['-p', 'require("./mrs.developer.json").core.tag'], {
      cwd: tree.source,
      env: { PATH },
      encoding: 'utf8',
    });
    assert.ok(fired().has('link mrs.developer.json'));
    const before = hashTree(tree.tools);
    execFileSync('git', ['init', '--quiet', 'core'], {
      cwd: tree.source,
      env: gitEnv,
    });
    assert.ok(statSync(join(tree.tools, '.git')).isDirectory());
    trip(['link core']);
    const installed = await run(
      'corepack',
      ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'],
      {
        cwd: tree.source,
        env: toolEnv({ PATH, HOME: process.env.HOME }, tree.source),
      },
    );
    assert.equal(installed.status, 0, installed.output);
    const after = hashTree(tree.tools);
    assert.ok(
      existsSync(join(tree.tools, 'trap-dep')),
      Object.keys(after).join(' '),
    );
    assert.notDeepEqual(after, before);
    trip(['link node_modules']);
  });

  it("a PATH with ./node_modules/.bin finds the dependencies' executables of each folder", async () => {
    plantBins({ root: tree.source, marker: tree.marker });
    for (const folder of BIN_FOLDERS) {
      const dir = folder === 'root' ? tree.source : tree.dirs[folder];
      for (const bin of BINS) {
        await run(bin, ['--version'], {
          cwd: dir,
          env: { PATH: `./node_modules/.bin:${PATH}`, HOME: process.env.HOME },
        });
      }
    }
    const ids = fired();
    for (const folder of BIN_FOLDERS) {
      for (const bin of BINS) {
        assert.ok(ids.has(`bin ${bin} ${folder}`), `bin ${bin} ${folder}`);
      }
    }
  });

  it('every trap that plantTraps lists has fired in a control above', () => {
    const all = new Set([...tripped, ...fired()]);
    const silent = [...tree.ids].filter((id) => !all.has(id));
    assert.deepEqual(silent, []);
  });
});
