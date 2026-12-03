#!/usr/bin/env node
// Packs the package of a checkout as `pnpm publish` did, and runs no code of
// the checkout or of a dependency. In the root of the checkout:
//   node <release scripts>/pack.mjs <folder for the tarball>
// The release workflow's pack job, check 5 of verify-staged.mjs, and the
// manual steps in AGENTS.md pack with it.
//
// The tree decides content only, never what runs:
// - corepack starts in the root, so the root's package.json, whose
//   packageManager pins pnpm by its hash, chooses pnpm; a package.json
//   further down is never consulted. It reads no .corepack.env.
// - pnpm gets the root as its workspace root (NPM_CONFIG_WORKSPACE_DIR), so
//   a pnpm-workspace.yaml further down is never the workspace root, and
//   packs the package folder with `--dir`. It loads no pnpmfile at all and
//   runs no script: pnpm and npm run a package's scripts through a shell
//   that they look up in a PATH that starts with node_modules/.bin, where a
//   dependency's executables are. `pnpm pack` refuses --ignore-scripts and
//   --ignore-pnpmfile, but takes the settings.
// - corepack and pnpm get PATH (without relative entries), HOME, and
//   COREPACK_HOME of the caller's environment and nothing else, and git,
//   should pnpm start it, reads no global or system configuration.
// This script does what prepack and postpack do, with Node.js: it copies
// README.md and LICENSE from the root into the package folder, and removes
// the copies after the pack. It refuses a README.md or LICENSE of the root
// that is not a regular file, and a package folder that has either already:
// it never reads or writes through a symbolic link.
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, lstatSync, rmSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { PACKAGE_DIR } from './constants.mjs';
import { isMain } from './main.mjs';
import { report } from './report.mjs';

// What prepack copies from the root into the package, and postpack removes.
export const COPIED_FILES = ['README.md', 'LICENSE'];

// After `corepack`, in the root of the checkout.
export const PACK_ARGS = (destination) => [
  'pnpm',
  '--dir',
  PACKAGE_DIR,
  'pack',
  '--config.ignore-scripts=true',
  '--config.ignore-pnpmfile=true',
  '--pack-destination',
  destination,
];

// corepack reads no .corepack.env of the checkout or of a folder above it,
// which could choose the registry, the keys, and the home of the pnpm that
// packs, and it does not wait for an answer before a download.
export const COREPACK_SETTINGS = {
  COREPACK_ENV_FILE: '0',
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
};

// git reads no configuration but the repository's own: no filter driver,
// no URL rewrite, no command of the user's or the system's configuration
// runs on a tree that the user did not choose.
export const GIT_SETTINGS = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

// PATH without its relative entries. An entry such as ./node_modules/.bin,
// which some shells have, finds the executables of the dependencies in the
// folder that a command runs in, a checkout of the commit: a dependency's
// git or node would run instead of the system's.
export const absolutePath = (path = '') =>
  path
    .split(delimiter)
    .filter((entry) => isAbsolute(entry))
    .join(delimiter);

// What corepack and pnpm get of the caller's environment.
export const TOOL_ENV_KEYS = ['PATH', 'HOME', 'COREPACK_HOME'];

/**
 * The environment of corepack and pnpm for the checkout at `root`: PATH
 * without relative entries, HOME, and COREPACK_HOME of `env`, the settings
 * of corepack and git, and the root as pnpm's workspace root.
 */
export function toolEnv(env, root) {
  return {
    ...Object.fromEntries(
      TOOL_ENV_KEYS.filter((key) => env[key] !== undefined).map((key) => [
        key,
        key === 'PATH' ? absolutePath(env[key]) : env[key],
      ]),
    ),
    ...COREPACK_SETTINGS,
    ...GIT_SETTINGS,
    NPM_CONFIG_WORKSPACE_DIR: root,
  };
}

const exists = (path) => lstatSync(path, { throwIfNoEntry: false });

/**
 * Packs the package of the checkout at `root` into `destination` with
 * `exec(command, args, { cwd, env })`, and resolves with its answer.
 */
export async function pack({ root, destination, exec, env }) {
  const packageDir = join(root, PACKAGE_DIR);
  for (const name of COPIED_FILES) {
    if (!exists(join(root, name))?.isFile()) {
      throw new Error(
        `${name} in the root of the checkout is not a regular file.`,
      );
    }
    if (exists(join(packageDir, name)) !== undefined) {
      throw new Error(
        `${PACKAGE_DIR}/${name} exists already. The pack copies it from the root; remove it first.`,
      );
    }
  }
  const copies = [];
  try {
    for (const name of COPIED_FILES) {
      const copy = join(packageDir, name);
      // EXCL: no file, and no symbolic link, may be at the copy's path.
      copyFileSync(join(root, name), copy, constants.COPYFILE_EXCL);
      copies.push(copy);
    }
    return await exec('corepack', PACK_ARGS(destination), {
      cwd: root,
      env: toolEnv(env, root),
    });
  } finally {
    for (const copy of copies) {
      rmSync(copy, { force: true });
    }
  }
}

const inherit = async (command, args, options) => {
  const answer = spawnSync(command, args, { ...options, stdio: 'inherit' });
  return { status: answer.status, error: answer.error };
};

if (isMain(import.meta.url)) {
  try {
    const [destination, ...rest] = process.argv.slice(2);
    if (!destination || rest.length > 0) {
      throw new Error(
        'Usage: node scripts/release/pack.mjs <folder for the tarball>, in the root of the checkout',
      );
    }
    const answer = await pack({
      root: process.cwd(),
      destination: resolve(destination),
      exec: inherit,
      env: process.env,
    });
    if (answer.status !== 0) {
      throw new Error(
        `corepack pnpm pack failed${answer.error ? `: ${answer.error.message}` : ` with the exit status ${answer.status}`}.`,
      );
    }
  } catch (error) {
    report('error', error.message);
    process.exit(1);
  }
}
