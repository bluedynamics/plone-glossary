#!/usr/bin/env node
// Compares the contents of two npm tarballs, such as a staged tarball from
// `npm stage download` and a `pnpm pack` of the tag on your own machine:
//   node scripts/release/compare-tarballs.mjs <first.tgz> <second.tgz>
// Their shasums may differ, because pnpm writes the replaced workspace:
// entries of devDependencies in a random order; tarball.mjs says what counts,
// and which tarballs it refuses to read.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareContents, readTarball } from './tarball.mjs';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [first, second, ...rest] = process.argv.slice(2);
  if (!first || !second || rest.length > 0) {
    console.error(
      'Usage: node scripts/release/compare-tarballs.mjs <first.tgz> <second.tgz>',
    );
    process.exit(1);
  }
  // A tarball that a pack would not produce is refused with its reason.
  const read = (path) => {
    try {
      return readTarball(readFileSync(path));
    } catch (error) {
      console.error(`${path}: ${error.message}`);
      return process.exit(1);
    }
  };
  const files = read(first);
  const differences = compareContents(files, read(second));
  for (const difference of differences) {
    console.log(difference);
  }
  if (differences.length > 0) {
    process.exit(1);
  }
  console.log(
    `The tarballs have the same contents, ${files.size} file${files.size === 1 ? '' : 's'}.`,
  );
}
