#!/usr/bin/env node
// Checks the tarball that the release workflow packed, before it is staged.
// Run it in the root of the checkout that was packed:
//   node scripts/release/check-tarball.mjs <folder with the tarball> <version>
// It fails when
// - the folder holds anything but one tarball with the name that pnpm gives
//   the package's tarball,
// - package.json in the tarball names another package or version, still has
//   a `workspace:` specifier, has a field `tag` or a publishConfig other than
//   public access (npm would take them as options), or a development
//   dependency on another Volto than the core entry of mrs.developer.json,
// - README.md or LICENSE is missing,
// - the files differ from the list that `npm pack --dry-run` derives from the
//   `files` field of packages/plone-glossary/package.json,
// - PUBLISHED_TARBALL and PUBLISHED_INTEGRITY are set, as for a dry run of a
//   version on the registry, and the tarball does not have the contents of
//   the published one (see tarball.mjs; the bytes may differ).
// It prints the checksums and the number of files. In GitHub Actions it
// writes the outputs name, path, files, shasum, integrity, and
// matches-published.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PACKAGE_DIR, PACKAGE_NAME, PUBLISH_CONFIG } from './constants.mjs';
import { report, setOutputs } from './report.mjs';
import { compareContents, readTarball, sameData } from './tarball.mjs';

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

export function manifestErrors(text, { version, voltoVersion }) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return ['package.json in the tarball is not JSON.'];
  }
  const errors = [];
  if (manifest.name !== PACKAGE_NAME) {
    errors.push(
      `package.json in the tarball names ${manifest.name}, not ${PACKAGE_NAME}.`,
    );
  }
  if (manifest.version !== version) {
    errors.push(
      `package.json in the tarball has the version ${manifest.version}, not ${version}.`,
    );
  }
  if ('tag' in manifest) {
    errors.push(
      `package.json in the tarball has a field tag, which npm would stage under instead of the computed dist-tag.`,
    );
  }
  if (
    !sameData(
      JSON.stringify(manifest.publishConfig),
      JSON.stringify(PUBLISH_CONFIG),
    )
  ) {
    errors.push(
      `package.json in the tarball has the publishConfig ${JSON.stringify(manifest.publishConfig)}, not ${JSON.stringify(PUBLISH_CONFIG)}.`,
    );
  }
  const volto = manifest.devDependencies?.['@plone/volto'];
  if (volto !== voltoVersion) {
    errors.push(
      `package.json in the tarball has the development dependency @plone/volto ${volto}, but mrs.developer.json pins Volto ${voltoVersion}.`,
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

const integrityOf = (bytes) =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

// The files of the published tarball, downloaded from the registry and
// checked against the integrity that the registry lists for it.
export async function readPublished(url, integrity, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`The registry answered ${response.status} for ${url}.`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (integrityOf(bytes) !== integrity) {
    throw new Error(
      `The tarball from ${url} does not have the integrity that the registry lists, ${integrity}.`,
    );
  }
  return readTarball(bytes);
}

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
    ...options,
  });

async function check(folder, version) {
  const errors = [];
  const voltoVersion = JSON.parse(readFileSync('mrs.developer.json', 'utf8'))
    .core.tag;
  const expectedName = tarballName(PACKAGE_NAME, version);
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
  const integrity = integrityOf(bytes);

  const contents = readTarball(bytes);
  const entries = [...contents.keys()];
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
    const manifest = contents.get('package/package.json').toString('utf8');
    errors.push(...manifestErrors(manifest, { version, voltoVersion }));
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

  const publishedUrl = process.env.PUBLISHED_TARBALL ?? '';
  let matchesPublished = false;
  if (publishedUrl !== '') {
    const published = await readPublished(
      publishedUrl,
      process.env.PUBLISHED_INTEGRITY ?? '',
    );
    const differences = compareContents(published, contents);
    if (differences.length > 0) {
      errors.push(
        `The tarball does not have the contents of the published ${version} (first: published, second: packed): ${differences.join(', ')}.`,
      );
    } else {
      matchesPublished = true;
    }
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
    publishedCompared: publishedUrl !== '',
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
    const result = await check(folder, version);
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
      report(
        'notice',
        'The tarball has the contents of the published one. Its shasum may differ: pnpm writes the replaced workspace: entries in a random order.',
      );
    }
    setOutputs(outputs);
  } catch (error) {
    report('error', error.message);
    process.exit(1);
  }
}
