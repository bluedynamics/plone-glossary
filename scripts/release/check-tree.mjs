#!/usr/bin/env node
// Refuses a checkout that holds anything but regular files and folders. In
// the root of a checkout of the released commit:
//   node <release scripts>/check-tree.mjs          the checkout
//   node <release scripts>/check-tree.mjs core     Volto's checkout in core/
// The release workflow runs it right after its checkout of the tag and after
// Volto's, check 5 of verify-staged.mjs on its own checkouts, and AGENTS.md's
// manual sequences before anything else reads the tree.
//
// A symbolic link lets a tree make a step read or run something else than
// the tree's own regular files: mrs.developer.json pointing to JavaScript,
// node_modules or core pointing out of the checkout. Neither this
// repository nor Volto has one, so the release refuses them all, and
// submodules too:
// - from git's tree of HEAD (the modes of `git ls-tree -r`), so that nothing
//   has to be read to find out;
// - in the working tree, for every tracked path: each folder on its way a
//   real folder, the file a regular file;
// - for the checkout, in the package's folder, where the pack also reads
//   untracked files: every entry a regular file or folder (node_modules,
//   which an install fills with links, excepted).
// git runs without the user's or the system's configuration and with a PATH
// without relative entries.
import { spawnSync } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PACKAGE_DIR } from './constants.mjs';
import { isMain } from './main.mjs';
import { GIT_SETTINGS, absolutePath } from './pack.mjs';

const REGULAR = new Set(['100644', '100755']);
const KINDS = { 120000: 'a symbolic link', 160000: 'a submodule' };

// "<mode> <type> <hash>\t<path>\0" for each entry of `git ls-tree -r -z`.
function parseTree(text) {
  return text
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const tab = entry.indexOf('\t');
      const [mode] = entry.slice(0, tab).split(' ');
      return { mode, path: entry.slice(tab + 1) };
    });
}

function walk(root, folder, problems) {
  let entries;
  try {
    entries = readdirSync(join(root, folder), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = `${folder}/${entry.name}`;
    if (entry.name === 'node_modules') continue;
    if (entry.isDirectory()) {
      walk(root, path, problems);
    } else if (!entry.isFile()) {
      problems.push(`${path} is not a regular file or folder.`);
    }
  }
}

/**
 * What a checkout at `dir` holds besides regular files and folders: git's
 * tree of HEAD, read with `git(args)`, which resolves with `{ status,
 * stdout, stderr }`, then the working tree, and the folders of `folders`.
 */
export async function treeProblems({ dir, git, folders = [] }) {
  const listed = await git(['ls-tree', '-r', '-z', '--full-tree', 'HEAD']);
  if (listed.status !== 0) {
    return [
      `git cannot list the tree in ${dir}: ${String(listed.stderr).trim()}`,
    ];
  }
  const problems = [];
  const folderChecked = new Map();
  for (const { mode, path } of parseTree(listed.stdout)) {
    if (!REGULAR.has(mode)) {
      problems.push(
        `${path} is ${KINDS[mode] ?? `an entry of the mode ${mode}`} in the tree.`,
      );
      continue;
    }
    const parts = path.split('/');
    for (let length = 1; length <= parts.length; length += 1) {
      const at = parts.slice(0, length).join('/');
      const file = length === parts.length;
      if (!file && folderChecked.has(at)) {
        if (folderChecked.get(at)) break;
        continue;
      }
      const stat = lstatSync(join(dir, at), { throwIfNoEntry: false });
      const wrong = file ? !stat?.isFile() : !stat?.isDirectory();
      if (!file) folderChecked.set(at, wrong);
      if (wrong) {
        problems.push(
          `${at} is not a regular ${file ? 'file' : 'folder'} in the working tree.`,
        );
        break;
      }
    }
  }
  for (const folder of folders) {
    walk(dir, folder, problems);
  }
  return [...new Set(problems)];
}

/** git in `dir`, without the user's or the system's configuration. */
export const gitIn = (dir) => async (args) => {
  const answer = spawnSync(
    'git',
    ['-c', 'core.fsmonitor=false', '--no-replace-objects', ...args],
    {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !key.startsWith('GIT_'),
          ),
        ),
        ...GIT_SETTINGS,
        PATH: absolutePath(process.env.PATH),
      },
    },
  );
  return {
    status: answer.status,
    stdout: answer.stdout ?? '',
    stderr: answer.stderr ?? String(answer.error ?? ''),
  };
};

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1) {
    console.error(
      'Usage: node scripts/release/check-tree.mjs [<folder>], in the root of the checkout',
    );
    process.exit(1);
  }
  const dir = resolve(args[0] ?? '.');
  const problems = await treeProblems({
    dir,
    git: gitIn(dir),
    folders: args.length === 0 ? [PACKAGE_DIR] : [],
  });
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`error: ${problem}`);
    }
    console.error(
      'error: A release refuses symbolic links, submodules, and other entries than regular files and folders in the tree.',
    );
    process.exit(1);
  }
  console.log(`${dir} holds regular files and folders only.`);
}
