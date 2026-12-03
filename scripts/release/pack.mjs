#!/usr/bin/env node
// Packs the package of a checkout as `pnpm publish` did, and runs no script
// of the package or of a dependency. In the root of the checkout:
//   node <release scripts>/pack.mjs <folder for the tarball>
// The release workflow's pack job, check 5 of verify-staged.mjs, and the
// manual steps in AGENTS.md pack with it.
//
// pnpm and npm run a package's scripts through a shell that they look up in
// a PATH that starts with node_modules/.bin. After an install, every
// executable that a dependency names there, such as sh or cp, would run in
// the package's prepack and postpack. So pnpm packs with scripts off
// (`pnpm pack` refuses --ignore-scripts, but takes the setting), and this
// script does what prepack and postpack do, with Node.js: it copies README.md
// and LICENSE from the root into the package folder, and removes the copies
// after the pack. It refuses a README.md or LICENSE of the root that is not
// a regular file, and a package folder that has either already: it never
// reads or writes through a symbolic link.
//
// pnpm runs through corepack, which reads no .corepack.env and asks nothing
// before a download. Everything else of the environment is the caller's.
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, lstatSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PACKAGE_DIR } from './constants.mjs';
import { isMain } from './main.mjs';
import { report } from './report.mjs';

// What prepack copies from the root into the package, and postpack removes.
export const COPIED_FILES = ['README.md', 'LICENSE'];

// After `corepack`, in the package's folder.
export const PACK_ARGS = (destination) => [
  'pnpm',
  'pack',
  '--config.ignore-scripts=true',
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
      cwd: packageDir,
      env,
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
      env: { ...process.env, ...COREPACK_SETTINGS },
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
