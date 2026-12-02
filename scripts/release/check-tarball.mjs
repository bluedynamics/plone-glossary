#!/usr/bin/env node
// Checks the tarball that the release workflow packed, before it is staged.
// Run it in the root of the checkout that was packed:
//   node scripts/release/check-tarball.mjs <folder with the tarball> <version>
// It fails when
// - the folder holds anything but one tarball with the name that pnpm gives
//   the package's tarball,
// - package.json in the tarball names another package or version, or still
//   has a `workspace:` specifier,
// - README.md or LICENSE is missing,
// - the files differ from the list that `npm pack --dry-run` derives from the
//   `files` field of packages/plone-glossary/package.json,
// - PUBLISHED_INTEGRITY is set, as for a dry run of a version on the
//   registry, and the tarball differs from the published one.
// It prints the checksums and the number of files. In GitHub Actions it
// writes the outputs name, path, files, shasum, integrity, and
// matches-published.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { report, setOutputs } from './report.mjs';

const PACKAGE_DIR = 'packages/plone-glossary';
const REQUIRED = ['package.json', 'README.md', 'LICENSE'];
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

export function tarballName(packageName, version) {
  return `${packageName.replace(/^@/, '').replace('/', '-')}-${version}.tgz`;
}

export function manifestErrors(text, { name, version }) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return ['package.json in the tarball is not JSON.'];
  }
  const errors = [];
  if (manifest.name !== name) {
    errors.push(
      `package.json in the tarball names ${manifest.name}, not ${name}.`,
    );
  }
  if (manifest.version !== version) {
    errors.push(
      `package.json in the tarball has the version ${manifest.version}, not ${version}.`,
    );
  }
  const workspace = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {})
      .filter(([, spec]) => String(spec).startsWith('workspace:'))
      .map(([dependency, spec]) => `${field} ${dependency} ${spec}`),
  );
  if (workspace.length > 0) {
    errors.push(
      `pnpm did not replace these specifiers in the tarball: ${workspace.join(', ')}.`,
    );
  } else if (text.includes('workspace:')) {
    errors.push('package.json in the tarball still contains workspace:.');
  }
  return errors;
}

export function missingRequiredFiles(files) {
  return REQUIRED.filter((file) => !files.includes(file));
}

export function compareFiles(expected, actual) {
  const want = new Set(expected);
  const have = new Set(actual);
  return {
    missing: expected.filter((file) => !have.has(file)).sort(),
    extra: actual.filter((file) => !want.has(file)).sort(),
  };
}

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
    ...options,
  });

function check(folder, version) {
  const errors = [];
  const { name } = JSON.parse(
    readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8'),
  );
  const expectedName = tarballName(name, version);
  const found = readdirSync(folder);
  if (found.length !== 1 || found[0] !== expectedName) {
    return {
      errors: [
        `${folder} should hold ${expectedName} only, it holds: ${found.join(', ') || 'nothing'}.`,
      ],
    };
  }
  const path = resolve(folder, expectedName);
  const bytes = readFileSync(path);
  const shasum = createHash('sha1').update(bytes).digest('hex');
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

  const entries = run('tar', ['-tzf', path])
    .split('\n')
    .filter((entry) => entry !== '' && !entry.endsWith('/'));
  const outside = entries.filter((entry) => !entry.startsWith('package/'));
  if (outside.length > 0) {
    errors.push(
      `The tarball has entries outside package/: ${outside.join(', ')}.`,
    );
  }
  const files = entries
    .filter((entry) => entry.startsWith('package/'))
    .map((entry) => entry.slice('package/'.length));

  const missingRequired = missingRequiredFiles(files);
  if (missingRequired.length > 0) {
    errors.push(`The tarball lacks ${missingRequired.join(', ')}.`);
  }
  if (files.includes('package.json')) {
    const manifest = run('tar', ['-xzOf', path, 'package/package.json']);
    errors.push(...manifestErrors(manifest, { name, version }));
  }

  // npm derives the list from the `files` field on its own; its prepack and
  // postpack scripts copy README.md and LICENSE in and remove them again.
  const [packed] = JSON.parse(
    run('npm', ['pack', '--dry-run', '--json'], { cwd: PACKAGE_DIR }),
  );
  const expected = packed.files.map((file) => file.path);
  const { missing, extra } = compareFiles(expected, files);
  if (missing.length > 0) {
    errors.push(
      `The tarball lacks files that npm would pack: ${missing.join(', ')}.`,
    );
  }
  if (extra.length > 0) {
    errors.push(
      `The tarball has files that npm would not pack: ${extra.join(', ')}.`,
    );
  }

  const published = process.env.PUBLISHED_INTEGRITY ?? '';
  const matchesPublished = published !== '' && published === integrity;
  if (published !== '' && !matchesPublished) {
    errors.push(
      `The tarball differs from the published one of ${version}: ${integrity}, published ${published}.`,
    );
  }
  return {
    errors,
    outputs: {
      name: expectedName,
      path,
      files: files.length,
      shasum,
      integrity,
      'matches-published': String(matchesPublished),
    },
    expectedCount: expected.length,
    publishedCompared: published !== '',
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [folder, version, ...rest] = process.argv.slice(2);
    if (!folder || !version || rest.length > 0) {
      throw new Error(
        'Usage: node scripts/release/check-tarball.mjs <folder> <version>',
      );
    }
    const result = check(folder, version);
    for (const error of result.errors) {
      report('error', error);
    }
    if (result.errors.length > 0) {
      process.exit(1);
    }
    const { outputs } = result;
    report('info', `Tarball: ${outputs.path}`);
    report(
      'info',
      `Files: ${outputs.files}, as npm would pack (${result.expectedCount}).`,
    );
    report('info', `Shasum: ${outputs.shasum}`);
    report('info', `Integrity: ${outputs.integrity}`);
    if (result.publishedCompared) {
      report('notice', 'The tarball is byte for byte the published one.');
    }
    setOutputs(outputs);
  } catch (error) {
    report('error', error.message);
    process.exit(1);
  }
}
