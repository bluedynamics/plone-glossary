#!/usr/bin/env node
// The Volto that a release puts into core/. In the root of a checkout:
//   node <release scripts>/volto.mjs
// prints the tag that mrs.developer.json pins. The release workflow, check 5
// of verify-staged.mjs, and the checklist by hand in AGENTS.md read the pin
// with it, and fetch Volto from VOLTO_URL alone.
//
// The tree decides the tag only, never where Volto comes from and never what
// runs: mrs.developer.json must be a regular file, it is read as JSON with
// JSON.parse (never with require, which would run a symbolic link to a
// JavaScript file), it must name VOLTO_URL, and the tag must look like a
// version. Anything else fails with the reason.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from './main.mjs';

export const VOLTO_URL = 'https://github.com/plone/volto.git';
const VERSION_TAG =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;

/** The tag of Volto that mrs.developer.json in `root` pins, or an error. */
export function readVoltoTag(root) {
  const path = join(root, 'mrs.developer.json');
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      'mrs.developer.json in the root of the checkout is missing or not a regular file.',
    );
  }
  let core;
  try {
    ({ core } = JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    throw new Error('mrs.developer.json is not JSON.');
  }
  if (core?.https !== VOLTO_URL) {
    throw new Error(
      `mrs.developer.json names Volto at ${JSON.stringify(core?.https)}; a release fetches Volto only from ${VOLTO_URL}.`,
    );
  }
  if (typeof core.tag !== 'string' || !VERSION_TAG.test(core.tag)) {
    throw new Error(
      `mrs.developer.json pins Volto at ${JSON.stringify(core.tag)}, which is not a version such as 19.8.2.`,
    );
  }
  return core.tag;
}

if (isMain(import.meta.url)) {
  try {
    if (process.argv.length > 2) {
      throw new Error(
        'Usage: node scripts/release/volto.mjs, in the root of the checkout',
      );
    }
    console.log(readVoltoTag(process.cwd()));
  } catch (error) {
    // To stderr: the caller takes stdout as the tag.
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}
