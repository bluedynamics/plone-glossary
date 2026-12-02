#!/usr/bin/env node
// The npm dist-tag of a release, computed from its version and the versions
// that the registry has already:
// - a final version gets `latest`;
// - a prerelease gets `latest` as long as the registry has no final version
//   of the package, and its prerelease name once a final version exists.
// Prereleases are named `alpha`, `beta`, or `rc`, such as 1.1.0-beta.0.
// A version with a prerelease part is not final. That includes the stub
// version 0.0.0-stage that the registry created when the package was first
// staged.
// Usage, with the registry's versions on standard input:
//   npm view @bluedynamics/plone-glossary versions --json | node scripts/release/dist-tag.mjs <version>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const PRERELEASE_NAMES = ['alpha', 'beta', 'rc'];

// Semantic Versioning 2.0.0 without build metadata, which npm does not keep.
const IDENTIFIER = String.raw`(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)`;
const VERSION = new RegExp(
  String.raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)` +
    String.raw`(?:-(${IDENTIFIER}(?:\.${IDENTIFIER})*))?$`,
);

// The prerelease identifiers of a version, an empty list for a final version,
// or null for a string that is not a version.
export function prereleaseOf(version) {
  const match = VERSION.exec(version);
  if (!match) {
    return null;
  }
  return match[4] === undefined ? [] : match[4].split('.');
}

function parts(version) {
  const match = VERSION.exec(version);
  if (!match) {
    throw new Error(`${version} is not a version such as 1.2.3.`);
  }
  return {
    numbers: match.slice(1, 4).map(Number),
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  };
}

export function isFinal(version) {
  return parts(version).prerelease.length === 0;
}

const NUMERIC = /^\d+$/;
const order = (left, right) => (left < right ? -1 : 1);

// -1, 0, or 1 as `a` has a lower, the same, or a higher precedence than `b`,
// as Semantic Versioning 2.0.0 defines it.
export function compareVersions(a, b) {
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < 3; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) {
      return order(left.numbers[index], right.numbers[index]);
    }
  }
  // A final version is higher than its prereleases.
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return Math.sign(right.prerelease.length - left.prerelease.length);
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const x = left.prerelease[index];
    const y = right.prerelease[index];
    if (x === undefined || y === undefined) {
      // The shorter list of otherwise equal identifiers is lower.
      return x === undefined ? -1 : 1;
    }
    if (x !== y) {
      const xNumeric = NUMERIC.test(x);
      const yNumeric = NUMERIC.test(y);
      if (xNumeric && yNumeric) {
        return order(Number(x), Number(y));
      }
      // Numeric identifiers are lower than alphanumeric ones, which compare
      // in ASCII order.
      return xNumeric !== yNumeric ? (xNumeric ? -1 : 1) : order(x, y);
    }
  }
  return 0;
}

export function distTag(version, publishedVersions) {
  const prerelease = prereleaseOf(version);
  if (prerelease === null) {
    throw new Error(
      `${version} is not a version such as 1.2.3 or 1.2.3-alpha.4.`,
    );
  }
  if (prerelease.length === 0) {
    return 'latest';
  }
  const [name] = prerelease;
  if (!PRERELEASE_NAMES.includes(name)) {
    throw new Error(
      `The prerelease name of ${version} is ${name}. Name a prerelease alpha, beta, or rc, such as 1.2.3-beta.0.`,
    );
  }
  const finals = publishedVersions.filter((published) => {
    if (prereleaseOf(published) === null) {
      throw new Error(
        `The registry lists ${published}, which is not a version.`,
      );
    }
    return isFinal(published);
  });
  return finals.length === 0 ? 'latest' : name;
}

// The output of `npm view <package> versions --json`: a list, or a single
// string when the package has one version.
export function parseVersionList(text) {
  if (text.trim() === '') {
    return [];
  }
  const data = JSON.parse(text);
  if (typeof data === 'string') {
    return [data];
  }
  if (Array.isArray(data) && data.every((item) => typeof item === 'string')) {
    return data;
  }
  throw new Error(
    'Expected the output of npm view <package> versions --json on standard input.',
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const version = process.argv[2];
    if (!version) {
      throw new Error(
        'Usage: npm view <package> versions --json | node scripts/release/dist-tag.mjs <version>',
      );
    }
    const published = parseVersionList(readFileSync(0, 'utf8'));
    console.log(distTag(version, published));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
