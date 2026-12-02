#!/usr/bin/env node
// The checks of the release workflow before anything is packed or uploaded.
// Run it in the root of a checkout of the tag with the history of main:
//   node scripts/release/check.mjs <tag> [--dry-run]
// It fails when
// - the tag is not a version such as 1.2.3 or 1.2.3-alpha.4,
// - the tag does not exist or the checkout is not at the tag,
// - packages/plone-glossary/package.json names another package or has
//   another repository.url than this repository,
// - packages/plone-glossary/package.json or the root package.json has
//   another version than the tag,
// - the tagged commit is not on main, that is not an ancestor of
//   refs/remotes/origin/main,
// - the registry cannot be read, does not know the package, or has the
//   version already,
// - the dist-tag cannot be computed, see dist-tag.mjs, or the version is
//   lower than the one that dist-tag points to now.
// A dry run reports what a real run would do. It only warns about a version
// on the registry and about that version's dist-tag pointing higher, so that
// it can rehearse the packing of a released tag; every other failure,
// including an unpublished version that would move its dist-tag backwards,
// fails it too.
// It reports all failures at once. In GitHub Actions it writes the outputs
// version, dist-tag, published, published-integrity, and published-tarball.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  MAIN_REF,
  PACKAGE_DIR,
  PACKAGE_NAME,
  REGISTRY,
  REPOSITORY_URL,
} from './constants.mjs';
import { compareVersions, distTag, prereleaseOf } from './dist-tag.mjs';
import { report, setOutputs } from './report.mjs';

const PACKAGE_JSON = `${PACKAGE_DIR}/package.json`;

export function evaluate(facts) {
  const { tag } = facts;
  if (prereleaseOf(tag) === null) {
    return {
      errors: [
        `The tag ${tag} is not a version such as 1.2.3 or 1.2.3-alpha.4.`,
      ],
      warnings: [],
      outputs: {},
    };
  }
  const errors = [];
  const warnings = [];
  if (facts.tagCommit === null) {
    errors.push(`There is no tag ${tag} in this repository.`);
  } else if (facts.headCommit !== facts.tagCommit) {
    errors.push(
      `The checkout is not at the tag: HEAD is ${facts.headCommit}, the tag ${tag} points to ${facts.tagCommit}.`,
    );
  }
  if (facts.packageName !== PACKAGE_NAME) {
    errors.push(
      `${PACKAGE_JSON} names ${facts.packageName}, not ${PACKAGE_NAME}.`,
    );
  }
  if (facts.repositoryUrl !== REPOSITORY_URL) {
    errors.push(
      `${PACKAGE_JSON} has the repository.url ${facts.repositoryUrl}. npm's trusted publishing needs ${REPOSITORY_URL}.`,
    );
  }
  if (facts.packageVersion !== tag) {
    errors.push(
      `The tag is ${tag}, but ${PACKAGE_JSON} has the version ${facts.packageVersion}.`,
    );
  }
  if (facts.rootVersion !== tag) {
    errors.push(
      `The tag is ${tag}, but the root package.json has the version ${facts.rootVersion}.`,
    );
  }
  if (facts.onMain === false) {
    errors.push(
      `The tagged commit ${facts.tagCommit} is not on main: it is not an ancestor of ${MAIN_REF}. Release from main only.`,
    );
  } else if (facts.onMain === null) {
    errors.push(
      `Cannot tell whether the tagged commit is on main: ${facts.onMainError}. The check needs ${MAIN_REF} with its history.`,
    );
  }
  const published = facts.publishedVersions.includes(tag);
  if (published) {
    const message = `${facts.packageName}@${tag} is on the registry already. A version can be published only once.`;
    if (facts.dryRun) {
      warnings.push(
        `${message} This is a dry run: a run that stages would stop here.`,
      );
    } else {
      errors.push(`${message} Release a new version.`);
    }
  }
  let tagForNpm = '';
  try {
    tagForNpm = distTag(tag, facts.publishedVersions);
  } catch (error) {
    errors.push(error.message);
  }
  const current = facts.distTags[tagForNpm];
  if (current !== undefined && compareVersions(tag, current) < 0) {
    const message = `${tag} would move the dist-tag ${tagForNpm} back from ${current}. A dist-tag never moves backwards: publish such a version by hand with another dist-tag, see AGENTS.md, section "Releasing".`;
    if (published && facts.dryRun) {
      warnings.push(message);
    } else {
      errors.push(message);
    }
  }
  return {
    errors,
    warnings,
    outputs: {
      version: tag,
      'dist-tag': tagForNpm,
      published: String(published),
      'published-integrity': facts.publishedIntegrity ?? '',
      'published-tarball': facts.publishedTarball ?? '',
    },
  };
}

// The commit of HEAD and of the tag, and whether the tag's commit is on main,
// in the repository at `cwd`. Every name given to git is fully qualified or
// a commit hash, and none starts with a dash: the tag is a version.
export function readGit(tag, cwd = process.cwd()) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const headCommit = git('rev-parse', 'HEAD');
  let tagCommit = null;
  try {
    tagCommit = git(
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/tags/${tag}^{commit}`,
    );
  } catch {
    // Without the tag there is no commit to look for on main.
    return { headCommit, tagCommit, onMain: undefined };
  }
  const ancestor = spawnSync(
    'git',
    ['merge-base', '--is-ancestor', tagCommit, MAIN_REF],
    { cwd, encoding: 'utf8' },
  );
  if (ancestor.status === 0 || ancestor.status === 1) {
    return { headCommit, tagCommit, onMain: ancestor.status === 0 };
  }
  return {
    headCommit,
    tagCommit,
    onMain: null,
    onMainError: ancestor.stderr.trim() || `git exited with ${ancestor.status}`,
  };
}

// The abbreviated metadata of the package, as npm itself reads it.
export async function readRegistry(name, version, fetchImpl = fetch) {
  const url = new URL(name.replace('/', '%2f'), REGISTRY);
  const response = await fetchImpl(url, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
    signal: AbortSignal.timeout(30_000),
  });
  // The package exists. A 404 means a wrong name or a broken registry, and
  // a list without versions would give a later prerelease `latest`.
  if (response.status === 404) {
    throw new Error(`The registry does not know ${name} (404 for ${url}).`);
  }
  if (!response.ok) {
    throw new Error(`The registry answered ${response.status} for ${url}.`);
  }
  const { versions = {}, 'dist-tags': distTags = {} } = await response.json();
  return {
    publishedVersions: Object.keys(versions),
    distTags,
    publishedIntegrity: versions[version]?.dist?.integrity,
    publishedTarball: versions[version]?.dist?.tarball,
  };
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

async function main(args) {
  const dryRun = args.includes('--dry-run');
  const [tag, ...rest] = args.filter((arg) => arg !== '--dry-run');
  if (!tag || rest.length > 0) {
    throw new Error('Usage: node scripts/release/check.mjs <tag> [--dry-run]');
  }
  if (prereleaseOf(tag) === null) {
    return evaluate({ tag });
  }
  const pkg = readJson(PACKAGE_JSON);
  const facts = {
    tag,
    dryRun,
    packageName: pkg.name,
    repositoryUrl: pkg.repository?.url,
    packageVersion: pkg.version,
    rootVersion: readJson('package.json').version,
    ...readGit(tag),
    ...(await readRegistry(PACKAGE_NAME, tag)),
  };
  const result = evaluate(facts);
  const versions = facts.publishedVersions.join(', ') || 'none';
  report('info', `Tag ${tag} at ${facts.tagCommit}, HEAD ${facts.headCommit}.`);
  report('info', `Versions on the registry: ${versions}.`);
  report('info', `Dist-tag: ${result.outputs['dist-tag'] || 'none'}.`);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const result = await main(process.argv.slice(2));
    for (const warning of result.warnings) {
      report('warning', warning);
    }
    for (const error of result.errors) {
      report('error', error);
    }
    if (result.errors.length > 0) {
      process.exit(1);
    }
    setOutputs(result.outputs);
    report('info', 'All checks passed.');
  } catch (error) {
    report('error', error.message);
    process.exit(1);
  }
}
