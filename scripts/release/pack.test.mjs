import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  COPIED_FILES,
  COREPACK_SETTINGS,
  GIT_SETTINGS,
  PACK_ARGS,
  pack,
  toolEnv,
} from './pack.mjs';
import { readTarball } from './tarball.mjs';
import { plantBins, plantTraps, trapManifest } from './traps.mjs';

const PACKAGE = 'packages/plone-glossary';
const README = 'The readme of the root.\n';
const LICENSE = 'The license of the root.\n';
// The package's own scripts, as in packages/plone-glossary/package.json.
const SCRIPTS = {
  prepack: 'cp ../../README.md ../../LICENSE ./',
  postpack: 'rm -f README.md LICENSE',
};
const rootManifest = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../package.json', import.meta.url)),
    'utf8',
  ),
);

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), 'pack-test-'));
});
after(() => {
  rmSync(root, { recursive: true, force: true });
});

let checkouts = 0;
/**
 * A checkout as the pack sees it: README.md and LICENSE in the root, the
 * package with the scripts of the real one, and, with `hostile`, executables
 * named cp and sh in the package's node_modules/.bin, as a dependency's bins
 * would be linked there. They write what ran into `marker`.
 */
function checkout({ hostile = false, at } = {}) {
  checkouts += 1;
  const dir = at ?? join(root, `checkout-${checkouts}`);
  const packageDir = join(dir, PACKAGE);
  mkdirSync(join(packageDir, 'src'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'dev',
      private: true,
      packageManager: rootManifest.packageManager,
    }),
  );
  writeFileSync(
    join(dir, 'pnpm-workspace.yaml'),
    "packages:\n  - 'packages/*'\n",
  );
  writeFileSync(join(dir, 'README.md'), README);
  writeFileSync(join(dir, 'LICENSE'), LICENSE);
  writeFileSync(
    join(packageDir, 'package.json'),
    JSON.stringify({
      name: '@bluedynamics/plone-glossary',
      version: '1.0.0',
      files: ['src'],
      scripts: SCRIPTS,
    }),
  );
  writeFileSync(join(packageDir, 'src', 'index.js'), 'export default 1;\n');
  const marker = join(dir, 'marker');
  if (hostile) {
    const bin = join(packageDir, 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    for (const name of ['cp', 'sh']) {
      writeFileSync(
        join(bin, name),
        `#!/bin/sh\necho "${name} of a dependency ran with $*" >> '${marker}'\n`,
      );
      chmodSync(join(bin, name), 0o755);
    }
  }
  return { dir, packageDir, marker };
}

/** A stand-in for corepack that records what it saw when it was called. */
function fakeExec(answer = { status: 0, stdout: '', stderr: '' }) {
  const calls = [];
  const exec = async (command, args, options) => {
    calls.push({
      command,
      args,
      ...options,
      copies: Object.fromEntries(
        COPIED_FILES.map((name) => {
          const path = join(options.cwd, PACKAGE, name);
          return [name, existsSync(path) ? readFileSync(path, 'utf8') : null];
        }),
      ),
    });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { exec, calls };
}

describe('pack', () => {
  it('copies README.md and LICENSE from the root, packs from the root without scripts and pnpmfiles, and removes the copies', async () => {
    const { dir, packageDir } = checkout();
    const { exec, calls } = fakeExec();
    const env = {
      PATH: './node_modules/.bin:/usr/bin::/bin:node_modules/.bin',
      HOME: '/home/someone',
      COREPACK_HOME: '/new/home',
      COREPACK_ENV_FILE: '1',
      COREPACK_NPM_REGISTRY: 'http://127.0.0.1:9/',
      NODE_OPTIONS: '--require /somewhere/else.cjs',
      GIT_DIR: '/somewhere/else',
      npm_config_ignore_scripts: 'false',
    };
    const result = await pack({
      root: dir,
      destination: '/the/destination',
      exec,
      env,
    });
    assert.equal(result.status, 0);
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.equal(call.command, 'corepack');
    assert.deepEqual(call.args, [
      'pnpm',
      '--dir',
      'packages/plone-glossary',
      'pack',
      '--config.ignore-scripts=true',
      '--config.ignore-pnpmfile=true',
      '--pack-destination',
      '/the/destination',
    ]);
    assert.deepEqual(call.args, PACK_ARGS('/the/destination'));
    assert.equal(call.cwd, dir);
    assert.deepEqual(call.env, {
      PATH: '/usr/bin:/bin',
      HOME: '/home/someone',
      COREPACK_HOME: '/new/home',
      COREPACK_ENV_FILE: '0',
      COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      NPM_CONFIG_WORKSPACE_DIR: dir,
    });
    assert.deepEqual(call.env, toolEnv(env, dir));
    assert.deepEqual(call.copies, { 'README.md': README, LICENSE });
    assert.deepEqual(COPIED_FILES, ['README.md', 'LICENSE']);
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });

  it('removes the copies when the pack fails, and returns its answer', async () => {
    const { dir, packageDir } = checkout();
    const failed = { status: 1, stdout: '', stderr: 'ERR_PNPM' };
    const result = await pack({
      root: dir,
      destination: '/d',
      exec: fakeExec(failed).exec,
      env: {},
    });
    assert.equal(result, failed);
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });

  it('removes the copies when corepack cannot be started', async () => {
    const { dir, packageDir } = checkout();
    await assert.rejects(
      pack({
        root: dir,
        destination: '/d',
        exec: fakeExec(new Error('spawn corepack ENOENT')).exec,
        env: {},
      }),
      /ENOENT/,
    );
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });

  for (const name of ['README.md', 'LICENSE']) {
    it(`refuses a ${name} of the root that is a symbolic link, and runs nothing`, async () => {
      const { dir, packageDir } = checkout();
      const secret = `${dir}-secret`;
      writeFileSync(secret, 'A file outside the checkout.\n');
      rmSync(join(dir, name));
      symlinkSync(secret, join(dir, name));
      const { exec, calls } = fakeExec();
      await assert.rejects(
        pack({ root: dir, destination: '/d', exec, env: {} }),
        new RegExp(
          `^Error: ${name} in the root of the checkout is not a regular file\\.`,
        ),
      );
      assert.equal(calls.length, 0);
      for (const copied of COPIED_FILES) {
        assert.equal(existsSync(join(packageDir, copied)), false, copied);
      }
    });

    it(`refuses a missing ${name} of the root, and runs nothing`, async () => {
      const { dir } = checkout();
      rmSync(join(dir, name));
      const { exec, calls } = fakeExec();
      await assert.rejects(
        pack({ root: dir, destination: '/d', exec, env: {} }),
        new RegExp(`${name} in the root of the checkout is not a regular file`),
      );
      assert.equal(calls.length, 0);
    });

    it(`refuses a package folder that has a ${name} already, and writes nothing through it`, async () => {
      const { dir, packageDir } = checkout();
      const outside = `${dir}-outside`;
      writeFileSync(outside, 'Not to be overwritten.\n');
      symlinkSync(outside, join(packageDir, name));
      const { exec, calls } = fakeExec();
      await assert.rejects(
        pack({ root: dir, destination: '/d', exec, env: {} }),
        new RegExp(
          `^Error: ${PACKAGE}/${name} exists already\\. The pack copies it from the root; remove it first\\.`,
        ),
      );
      assert.equal(calls.length, 0);
      assert.equal(readFileSync(outside, 'utf8'), 'Not to be overwritten.\n');
      // Its own copies, made before it found the file, are gone again.
      for (const copied of COPIED_FILES.filter((other) => other !== name)) {
        assert.equal(existsSync(join(packageDir, copied)), false, copied);
      }
    });
  }

  it('starts corepack without an env file and without a prompt, and git without global or system configuration', () => {
    assert.deepEqual(COREPACK_SETTINGS, {
      COREPACK_ENV_FILE: '0',
      COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    });
    assert.deepEqual(GIT_SETTINGS, {
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    });
  });
});

// The command line, as the release workflow and AGENTS.md run it, with a
// stand-in for corepack first in the path that writes down what it got.
describe('pack.mjs on the command line', () => {
  const script = fileURLToPath(new URL('./pack.mjs', import.meta.url));
  function standIn(status) {
    const { dir, packageDir } = checkout();
    const bin = join(dir, 'bin');
    const seen = join(dir, 'seen');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'corepack'),
      `#!/bin/sh\n{ echo "cwd=$(pwd)"; echo "args=$*"; env | grep -E '^(COREPACK_|GIT_|NPM_CONFIG_|NODE_OPTIONS=|HOME=)' | sort; ls ${PACKAGE}; } > '${seen}'\nexit ${status}\n`,
    );
    chmodSync(join(bin, 'corepack'), 0o755);
    const answer = spawnSync(process.execPath, [script, 'out'], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        HOME: join(dir, 'user'),
        COREPACK_ENV_FILE: '1',
        COREPACK_HOME: join(dir, 'home'),
        NODE_OPTIONS: '--no-warnings',
      },
    });
    return { answer, dir, packageDir, seen: readFileSync(seen, 'utf8') };
  }

  it('packs the checkout that it runs in, with corepack settings of its own', () => {
    const { answer, dir, packageDir, seen } = standIn(0);
    assert.equal(answer.status, 0, answer.stdout + answer.stderr);
    assert.equal(
      seen,
      [
        `cwd=${dir}`,
        `args=pnpm --dir packages/plone-glossary pack --config.ignore-scripts=true --config.ignore-pnpmfile=true --pack-destination ${join(dir, 'out')}`,
        'COREPACK_ENABLE_DOWNLOAD_PROMPT=0',
        'COREPACK_ENV_FILE=0',
        `COREPACK_HOME=${join(dir, 'home')}`,
        'GIT_CONFIG_GLOBAL=/dev/null',
        'GIT_CONFIG_NOSYSTEM=1',
        `HOME=${join(dir, 'user')}`,
        `NPM_CONFIG_WORKSPACE_DIR=${dir}`,
        'LICENSE',
        'README.md',
        'package.json',
        'src',
        '',
      ].join('\n'),
    );
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });

  it('fails when the pack fails, and removes the copies', () => {
    const { answer, packageDir } = standIn(3);
    assert.equal(answer.status, 1);
    assert.match(
      answer.stdout,
      /corepack pnpm pack failed with the exit status 3\./,
    );
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });
});

// pnpm itself, through corepack, at the version that the repository pins.
describe('pack with pnpm', () => {
  const env = { ...process.env, ...COREPACK_SETTINGS };
  const corepack = async (command, args, options) => {
    const answer = spawnSync(command, args, { ...options, encoding: 'utf8' });
    return {
      status: answer.status,
      stdout: answer.stdout ?? '',
      stderr: answer.stderr ?? String(answer.error ?? ''),
    };
  };

  it("runs no script and no executable of a dependency, and packs the root's README.md and LICENSE", async () => {
    const { dir, packageDir, marker } = checkout({ hostile: true });
    const destination = join(dir, 'out');
    const result = await pack({ root: dir, destination, exec: corepack, env });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      existsSync(marker),
      false,
      existsSync(marker) ? readFileSync(marker, 'utf8') : '',
    );
    const files = readTarball(
      readFileSync(join(destination, 'bluedynamics-plone-glossary-1.0.0.tgz')),
    );
    assert.deepEqual([...files.keys()].sort(), [
      'package/LICENSE',
      'package/README.md',
      'package/package.json',
      'package/src/index.js',
    ]);
    assert.equal(files.get('package/README.md').data.toString(), README);
    assert.equal(files.get('package/LICENSE').data.toString(), LICENSE);
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(packageDir, name)), false, name);
    }
  });

  it("runs the dependency's executables when pnpm runs the scripts, which is why the pack turns them off", async () => {
    const { dir, packageDir, marker } = checkout({ hostile: true });
    const result = await corepack(
      'corepack',
      ['pnpm', 'pack', '--pack-destination', join(dir, 'out')],
      { cwd: packageDir, env },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      readFileSync(marker, 'utf8'),
      /^sh of a dependency ran with -c cp \.\.\/\.\.\/README\.md \.\.\/\.\.\/LICENSE \.\/$/m,
    );
  });
});

// The invariant: between the checkout and the tarball nothing of the tree or
// of a dependency runs, and the tree does not choose the tools. A tree with
// a trap at every level that a tool looks at (traps.mjs), packed by
// pack.mjs with corepack and pnpm themselves.
describe('pack.mjs and a hostile tree', () => {
  // As some shells have it: the dependencies' executables of the folder that
  // a command runs in come first.
  const env = {
    ...process.env,
    PATH: `./node_modules/.bin:${process.env.PATH}`,
  };
  const run = async (command, args, options) => {
    const answer = spawnSync(command, args, { ...options, encoding: 'utf8' });
    return {
      status: answer.status,
      stdout: answer.stdout ?? '',
      stderr: answer.stderr ?? String(answer.error ?? ''),
    };
  };
  let hostiles = 0;
  function hostileCheckout() {
    hostiles += 1;
    const traps = join(root, `traps-${hostiles}`);
    const marker = join(traps, 'marker');
    const installLog = join(traps, 'install.log');
    const { dir, packageDir } = checkout({
      at: join(root, `hostile-${hostiles}`, 'checkout'),
    });
    const planted = plantTraps({ root: dir, marker, installLog, traps });
    for (const [level, path] of [
      ['root', join(dir, 'package.json')],
      ['the package', join(packageDir, 'package.json')],
    ]) {
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      writeFileSync(
        path,
        JSON.stringify(trapManifest(manifest, planted, level)),
      );
    }
    plantBins({ root: dir, marker, traps });
    return { dir, packageDir, marker, installLog, traps, ...planted };
  }
  const fired = (marker) =>
    existsSync(marker) ? readFileSync(marker, 'utf8') : '';

  it('runs no trap, with the pnpm that the root pins, and packs the content of the tree', async () => {
    const tree = hostileCheckout();
    const destination = join(tree.traps, 'out');
    const result = await pack({ root: tree.dir, destination, exec: run, env });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(fired(tree.marker), '');
    assert.equal(fired(tree.installLog), '');
    for (const home of tree.homes) {
      assert.equal(existsSync(home), false, home);
    }
    // The pnpm that corepack starts there: the root's pin.
    const version = await run(
      'corepack',
      ['pnpm', '--version', '--config.ignore-pnpmfile=true'],
      { cwd: tree.dir, env: toolEnv(env, tree.dir) },
    );
    assert.equal(
      version.stdout.trim(),
      rootManifest.packageManager.replace(/^pnpm@/, '').replace(/\+.*$/, ''),
    );
    assert.equal(fired(tree.marker), '');
    const files = readTarball(
      readFileSync(join(destination, 'bluedynamics-plone-glossary-1.0.0.tgz')),
    );
    assert.deepEqual([...files.keys()].sort(), [
      'package/LICENSE',
      'package/README.md',
      'package/package.json',
      'package/src/index.js',
    ]);
    assert.equal(files.get('package/README.md').data.toString(), README);
    assert.equal(files.get('package/LICENSE').data.toString(), LICENSE);
    assert.equal(
      files.get('package/src/index.js').data.toString(),
      'export default 1;\n',
    );
    for (const name of COPIED_FILES) {
      assert.equal(existsSync(join(tree.packageDir, name)), false, name);
    }
  });

  describe('the traps are live when the tools run the old way', () => {
    const plain = { PATH: process.env.PATH, HOME: process.env.HOME };

    it("round 4's pack, started in the package folder: corepack takes the package's packageManager", async () => {
      const tree = hostileCheckout();
      const answer = await run(
        'corepack',
        [
          'pnpm',
          'pack',
          '--config.ignore-scripts=true',
          '--pack-destination',
          join(tree.traps, 'out'),
        ],
        { cwd: tree.packageDir, env: { ...plain, COREPACK_ENV_FILE: '0' } },
      );
      assert.notEqual(answer.status, 0);
      assert.match(
        answer.stdout + answer.stderr,
        /This project is configured to use yarn/,
      );
    });

    it("pnpm without the root as its workspace root: the package's pnpm-workspace.yaml makes it load the package's pnpmfile, which turns the scripts on", async () => {
      const tree = hostileCheckout();
      await run(
        'corepack',
        [
          'pnpm',
          '--dir',
          PACKAGE,
          'pack',
          '--config.ignore-scripts=true',
          '--pack-destination',
          join(tree.traps, 'out'),
        ],
        { cwd: tree.dir, env: { ...plain, COREPACK_ENV_FILE: '0' } },
      );
      const ran = fired(tree.marker);
      assert.match(ran, /^pnpmfile of the package loaded$/m);
      assert.match(ran, /^pnpmfile of the package updateConfig$/m);
      assert.match(
        ran,
        /^sh of a dependency in packages\/plone-glossary ran with -c \S+prepack-script-of-the-package$/m,
      );
    });

    it("a pack from the root without the settings: the package's .npmrc names a pnpmfile, and the scripts run", async () => {
      const tree = hostileCheckout();
      await run(
        'corepack',
        [
          'pnpm',
          '--dir',
          PACKAGE,
          'pack',
          '--pack-destination',
          join(tree.traps, 'out'),
        ],
        {
          cwd: tree.dir,
          env: {
            ...plain,
            COREPACK_ENV_FILE: '0',
            NPM_CONFIG_WORKSPACE_DIR: tree.dir,
          },
        },
      );
      const ran = fired(tree.marker);
      assert.match(ran, /^pnpmfile setting of the package loaded$/m);
      assert.match(ran, /^global-pnpmfile setting of the package loaded$/m);
      assert.match(
        ran,
        /^sh of a dependency in packages\/plone-glossary ran with -c \S+postpack-script-of-the-package$/m,
      );
    });

    it("pnpm puts the dependencies' executables first in the PATH of what it runs", async () => {
      const tree = hostileCheckout();
      await run(
        'corepack',
        ['pnpm', '--dir', PACKAGE, 'exec', 'cp', 'a', 'b'],
        { cwd: tree.dir, env: toolEnv(plain, tree.dir) },
      );
      assert.match(
        fired(tree.marker),
        /^cp of a dependency in packages\/plone-glossary ran with a b$/m,
      );
    });

    it('corepack without COREPACK_ENV_FILE=0 reads .corepack.env', async () => {
      const tree = hostileCheckout();
      const answer = await run('corepack', ['pnpm', '--version'], {
        cwd: tree.dir,
        env: plain,
      });
      assert.notEqual(answer.status, 0);
      assert.match(answer.stdout + answer.stderr, /127\.0\.0\.1:9/);
    });
  });
});
