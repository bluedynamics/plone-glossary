#!/usr/bin/env node
// The checks before a maintainer approves a staged release, as one command.
// AGENTS.md, section "Releasing", lists them and says what each one means.
//
// Run it with the release scripts of a checkout you trust, a clone or a
// worktree at the previous release's tag (for the first release through the
// workflow: at the commit of main that you reviewed), in a clean checkout of
// the tag under review that `make install` has set up:
//   node <trusted checkout>/scripts/release/verify-staged.mjs <version> <stage-id> [--previous <version>]
// The previous release is the highest version tag below <version>, unless
// --previous names another one.
//
// It refuses to run with release scripts from the checkout under review.
// It only reads: git, which fetches origin's branches and tags, `gh run list`,
// `npm view`, `npm stage list`, `npm stage download`, and `pnpm pack` into a
// new folder. It never approves, rejects, or publishes anything. It prints the
// result of each check and exits with 1 unless every check that it can decide
// passes. Check 2 is not one of them: it prints the diff of what the pack job
// runs or reads since the previous release, and only you can judge it.
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tarballName } from './check-tarball.mjs';
import {
  GITHUB_REPOSITORY,
  MAIN_REF,
  PACKAGE_DIR,
  PACKAGE_NAME,
  REGISTRY,
} from './constants.mjs';
import {
  backwardsMessage,
  compareVersions,
  distTag,
  parseRegistryView,
  prereleaseOf,
} from './dist-tag.mjs';
import { isMain } from './main.mjs';
import { compareContents, readTarball } from './tarball.mjs';

// What the pack job of the workflow, or your own pack, runs or reads: the
// paths of check 2.
export const PACK_INPUTS = [
  '.github/workflows/release.yml',
  'scripts/release',
  '.pnpmfile.cjs',
  '.npmrc',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'mrs.developer.json',
  'package.json',
  `${PACKAGE_DIR}/package.json`,
  `${PACKAGE_DIR}/.npmrc`,
  `${PACKAGE_DIR}/.npmignore`,
  `${PACKAGE_DIR}/.gitignore`,
];

// What the first release through the workflow takes from the reviewed commit.
const RELEASE_TOOLS = ['.github/workflows/release.yml', 'scripts/release'];

// A stage ID as npm checks it.
const STAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// origin, by HTTPS or SSH.
const ORIGIN = new RegExp(
  String.raw`^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)` +
    GITHUB_REPOSITORY.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    String.raw`(?:\.git)?/?$`,
);

// npm runs in a folder of its own, so that no .npmrc of the checkout under
// review applies, and asks the public registry, also for the package's scope.
const SCOPE = PACKAGE_NAME.split('/')[0];
const NPM_REGISTRY = [
  `--registry=${REGISTRY}`,
  `--${SCOPE}:registry=${REGISTRY}`,
];

// git never runs an external diff program or a text conversion of the
// checkout's attributes.
const DIFF = ['diff', '--stat', '--no-ext-diff', '--no-textconv'];

export const USAGE =
  'Usage: node <trusted checkout>/scripts/release/verify-staged.mjs <version> <stage-id> [--previous <version>]';

export class UsageError extends Error {}

/** The version, the stage ID, and the previous release, if one is named. */
export function parseArguments(args) {
  const rest = [...args];
  let previous;
  const at = rest.indexOf('--previous');
  if (at !== -1) {
    previous = rest[at + 1];
    rest.splice(at, 2);
  }
  const [version, stageId, ...extra] = rest;
  if (!version || !stageId || extra.length > 0 || (at !== -1 && !previous)) {
    throw new UsageError(USAGE);
  }
  for (const value of [version, previous]) {
    if (value !== undefined && prereleaseOf(value) === null) {
      throw new UsageError(
        `${value} is not a version such as 1.2.3 or 1.2.3-alpha.4. ${USAGE}`,
      );
    }
  }
  if (!STAGE_ID.test(stageId)) {
    throw new UsageError(
      `${stageId} is not a stage ID, a UUID as npm stage list prints it. ${USAGE}`,
    );
  }
  return { version, stageId, previous };
}

/**
 * Runs a command without a shell and without input, and resolves with its
 * exit status (null when it could not run), its output, and its errors.
 */
export function run(command, args, { cwd }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) =>
      resolve({ status: null, stdout: '', stderr: error.message }),
    );
    child.on('close', (status) =>
      resolve({
        status,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      }),
    );
  });
}

const lines = (text) =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean);

// What a command said, for the details of a failed check.
const said = (result) => [...lines(result.stderr), ...lines(result.stdout)];

const parseJson = (text) => {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    return { error: error.message };
  }
};

/**
 * Check 3: exactly one run of release.yml, started by the push of the tag,
 * at the tagged commit, and successful.
 */
export function evaluateRuns(text, { version, tagCommit }) {
  const parsed = parseJson(text);
  if (!Array.isArray(parsed.value)) {
    return {
      status: 'fail',
      title: 'gh did not answer with a list of runs.',
      details: lines(text),
    };
  }
  const runs = parsed.value;
  const details = runs.map(
    (entry) =>
      `${entry?.url}: started by ${entry?.event}, ref ${entry?.headBranch}, commit ${entry?.headSha}, ${entry?.status}, ${entry?.conclusion || 'no conclusion'}`,
  );
  const byHand =
    'A run that you started by hand from the tag (the manual start) is not one of them: check that run on its page instead, see AGENTS.md.';
  if (runs.length !== 1) {
    return {
      status: 'fail',
      title: `gh lists ${runs.length} runs of release.yml started by a push at ${tagCommit}, not exactly one.`,
      details: [...details, byHand],
    };
  }
  const [entry] = runs;
  const problems = [];
  if (entry?.event !== 'push') {
    problems.push(`it was started by ${entry?.event}, not by a push`);
  }
  if (entry?.headBranch !== version) {
    problems.push(`its ref is ${entry?.headBranch}, not the tag ${version}`);
  }
  if (entry?.headSha !== tagCommit) {
    problems.push(`its commit is ${entry?.headSha}, not ${tagCommit}`);
  }
  if (entry?.conclusion !== 'success') {
    problems.push(
      `its conclusion is ${entry?.conclusion || entry?.status}, not success`,
    );
  }
  if (problems.length > 0) {
    return {
      status: 'fail',
      title: `The run of release.yml does not count: ${problems.join('; ')}.`,
      details: entry?.event === 'push' ? details : [...details, byHand],
    };
  }
  return {
    status: 'pass',
    title: `One run of release.yml, started by the push of the tag ${version} at ${tagCommit}, succeeded.`,
    details,
  };
}

/**
 * Check 4: exactly one staged version of the package, the version under
 * review with the stage ID given, under the dist-tag that the trusted
 * dist-tag rule computes from the registry's versions and dist-tags.
 */
export function evaluateStaged(viewText, stagedText, { version, stageId }) {
  let expected;
  try {
    const { versions, distTags } = parseRegistryView(viewText);
    expected = distTag(version, versions);
    const backwards = backwardsMessage(version, expected, distTags);
    if (backwards !== null) {
      throw new Error(backwards);
    }
  } catch (error) {
    return {
      status: 'fail',
      title: `The dist-tag of ${version} cannot be computed from npm view.`,
      details: [error.message],
    };
  }
  const parsed = parseJson(stagedText);
  if (!Array.isArray(parsed.value)) {
    return {
      status: 'fail',
      title: 'npm stage list did not answer with a list.',
      details: lines(stagedText),
    };
  }
  const staged = parsed.value;
  const details = staged.map(
    (item) =>
      `stage ${item?.id}: ${item?.packageName}@${item?.version} under the dist-tag ${item?.tag}`,
  );
  if (staged.length !== 1) {
    return {
      status: 'fail',
      title: `npm lists ${staged.length} staged versions of ${PACKAGE_NAME}, not exactly one.`,
      details,
    };
  }
  const [item] = staged;
  const problems = [];
  if (item?.packageName !== PACKAGE_NAME) {
    problems.push(`it is of ${item?.packageName}, not of ${PACKAGE_NAME}`);
  }
  if (String(item?.id).toLowerCase() !== stageId.toLowerCase()) {
    problems.push(`its stage ID is ${item?.id}, not ${stageId}`);
  }
  if (item?.version !== version) {
    problems.push(`its version is ${item?.version}, not ${version}`);
  }
  if (item?.tag !== expected) {
    problems.push(`its dist-tag is ${item?.tag}, not ${expected}`);
  }
  if (problems.length > 0) {
    return {
      status: 'fail',
      title: `The staged version does not count: ${problems.join('; ')}.`,
      details,
    };
  }
  return {
    status: 'pass',
    title: `npm lists one staged version: ${version}, stage ${stageId}, under the dist-tag ${expected}, as the trusted dist-tag rule computes it.`,
    details,
  };
}

// The only file in `folder`, which must be `name`, read strictly.
function readOnly(folder, name, what) {
  const found = readdirSync(folder);
  if (found.length !== 1 || found[0] !== name) {
    throw new Error(
      `${what} should be ${name} alone in ${folder}, the folder holds: ${found.join(', ') || 'nothing'}.`,
    );
  }
  return readTarball(readFileSync(join(folder, name)));
}

function readJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Runs the checks in the checkout that contains `cwd`, with the release
 * scripts in `toolsDir`. `exec` runs a command, see `run`; `makeFolder`
 * creates the empty folder for the tarballs. Resolves with the result of
 * each check, whether every check that this command decides passed, and the
 * folder.
 */
export async function verifyStaged({
  version,
  stageId,
  previous,
  cwd,
  toolsDir,
  exec = run,
  makeFolder = () => mkdtempSync(join(tmpdir(), 'verify-staged-')),
}) {
  const results = [];
  let folder;
  const record = (check, status, title, details = []) => {
    results.push({ check, status, title, details });
  };
  const done = () => ({
    results,
    passed: results.every(
      ({ status }) => status === 'pass' || status === 'read',
    ),
    folder,
  });

  // Setup: the checkout, the tools, origin.
  const top = await exec('git', ['rev-parse', '--show-toplevel'], { cwd });
  if (top.status !== 0) {
    record(
      'setup',
      'fail',
      'Run it in a checkout of the tag under review.',
      said(top),
    );
    return done();
  }
  const root = realpathSync(top.stdout.trim());
  const tools = realpathSync(toolsDir);
  if (tools === root || tools.startsWith(root + sep)) {
    record(
      'setup',
      'fail',
      `The release scripts come from the checkout under review, ${root}. Run those of a checkout you trust: the previous release's tag, or for the first release through the workflow the commit of main that you reviewed.`,
    );
    return done();
  }
  const toolsTop = await exec('git', ['rev-parse', '--show-toplevel'], {
    cwd: tools,
  });
  if (toolsTop.status !== 0) {
    record(
      'setup',
      'fail',
      `The release scripts in ${tools} are not in a git checkout. Run them from a clone or a worktree, so that their commit is known.`,
      said(toolsTop),
    );
    return done();
  }
  const toolsRoot = realpathSync(toolsTop.stdout.trim());
  const toolsHead = await exec('git', ['rev-parse', 'HEAD'], {
    cwd: toolsRoot,
  });
  const toolsChanges = await exec(
    'git',
    ['status', '--porcelain', '--', 'scripts/release'],
    { cwd: toolsRoot },
  );
  const toolsCommit = toolsHead.stdout.trim();
  if (
    relative(toolsRoot, tools) !== join('scripts', 'release') ||
    toolsHead.status !== 0 ||
    toolsChanges.status !== 0 ||
    toolsChanges.stdout.trim() !== ''
  ) {
    record(
      'setup',
      'fail',
      `The release scripts must be the committed folder scripts/release of their checkout, ${toolsRoot}.`,
      [...said(toolsHead), ...said(toolsChanges)],
    );
    return done();
  }
  record(
    'setup',
    'pass',
    `The release scripts are those of commit ${toolsCommit} in ${toolsRoot}, outside the checkout under review.`,
  );

  const git = (...args) => exec('git', args, { cwd: root });
  const origin = await git('remote', 'get-url', 'origin');
  const originUrl = origin.stdout.trim();
  if (origin.status !== 0 || !ORIGIN.test(originUrl)) {
    record(
      'setup',
      'fail',
      `origin must be github.com/${GITHUB_REPOSITORY}, the checks of main and of the tags read it. It is ${originUrl || 'not set'}.`,
      said(origin),
    );
    return done();
  }
  const fetched = await git('fetch', 'origin', '--tags');
  if (fetched.status !== 0) {
    record(
      'setup',
      'fail',
      'git fetch origin --tags failed. It also fails when a local tag differs from the tag on origin.',
      said(fetched),
    );
    return done();
  }
  record(
    'setup',
    'pass',
    `Fetched the branches and tags of origin, ${originUrl}.`,
  );

  const tagRef = `refs/tags/${version}`;
  const tag = await git(
    'rev-parse',
    '--verify',
    '--quiet',
    `${tagRef}^{commit}`,
  );
  if (tag.status !== 0) {
    record('setup', 'fail', `There is no tag ${version}, also not on origin.`);
    return done();
  }
  const tagCommit = tag.stdout.trim();

  // A difference in check 5 must not come from the setup.
  let setupPassed = true;
  const head = await git('rev-parse', 'HEAD');
  const status = await git('status', '--porcelain');
  const changes = status.status === 0 ? lines(status.stdout) : said(status);
  if (
    head.stdout.trim() === tagCommit &&
    status.status === 0 &&
    changes.length === 0
  ) {
    record(
      'setup',
      'pass',
      `HEAD is the tag ${version}, commit ${tagCommit}, and the working tree is clean.`,
    );
  } else {
    setupPassed = false;
    record(
      'setup',
      'fail',
      `The checkout must be at the tag ${version}, commit ${tagCommit}, and clean. HEAD is ${head.stdout.trim()}, and git status lists ${changes.length} line(s).`,
      changes,
    );
  }
  const pinned = readJsonFile(join(root, 'mrs.developer.json'))?.core?.tag;
  const checkedOut = readJsonFile(
    join(root, 'core/packages/volto/package.json'),
  )?.version;
  if (pinned !== undefined && pinned === checkedOut) {
    record(
      'setup',
      'pass',
      `core/ holds Volto ${checkedOut}, as mrs.developer.json pins it.`,
    );
  } else {
    setupPassed = false;
    record(
      'setup',
      'fail',
      `core/ must hold the Volto that mrs.developer.json pins, ${pinned ?? 'none'}, but holds ${checkedOut ?? 'none'}. Run make install.`,
    );
  }

  // The previous release, and whether the release scripts come from it.
  const refs = await git(
    'for-each-ref',
    '--format=%(refname:strip=2)',
    'refs/tags',
  );
  const releases = lines(refs.stdout).filter(
    (name) => prereleaseOf(name) !== null && compareVersions(name, version) < 0,
  );
  const base = previous ?? releases.sort(compareVersions).at(-1);
  const baseKnown = base !== undefined && releases.includes(base);
  if (!baseKnown) {
    record(
      'setup',
      'fail',
      base === undefined
        ? `There is no release tag below ${version} to compare with.`
        : `${base} is not a release tag below ${version}.`,
    );
  } else {
    const baseCommit = (
      await git(
        'rev-parse',
        '--verify',
        '--quiet',
        `refs/tags/${base}^{commit}`,
      )
    ).stdout.trim();
    const baseTools = await git(
      'ls-tree',
      '--name-only',
      `refs/tags/${base}`,
      '--',
      'scripts/release',
    );
    if (baseTools.stdout.trim() !== '') {
      if (toolsCommit === baseCommit) {
        record(
          'setup',
          'pass',
          `The release scripts are those of the previous release, ${base}.`,
        );
      } else {
        record(
          'setup',
          'fail',
          `The release scripts come from commit ${toolsCommit}, not from the previous release ${base}, commit ${baseCommit}. Run those of ${base}.`,
        );
      }
    } else {
      // The first release through the workflow: the previous release has no
      // release scripts, so they come from the reviewed commit of main, and
      // the tag must have the same ones.
      const reviewedOnMain = await git(
        'merge-base',
        '--is-ancestor',
        toolsCommit,
        MAIN_REF,
      );
      const sameTools = await git(
        ...DIFF,
        toolsCommit,
        tagRef,
        '--',
        ...RELEASE_TOOLS,
      );
      if (
        reviewedOnMain.status === 0 &&
        sameTools.status === 0 &&
        sameTools.stdout.trim() === ''
      ) {
        record(
          'setup',
          'pass',
          `${base} has no release scripts, so this is the first release through the workflow. The release scripts are those of ${toolsCommit} on main, and the tag has the same release.yml and scripts/release.`,
        );
      } else {
        record(
          'setup',
          'fail',
          `${base} has no release scripts, so this is the first release through the workflow: the release scripts must come from the reviewed commit of main, and the tag must have the same release.yml and scripts/release. Commit ${toolsCommit} ${reviewedOnMain.status === 0 ? 'is' : 'is not'} on main.`,
          [...said(reviewedOnMain), ...said(sameTools)],
        );
      }
    }
  }

  // 1. The tag is on main.
  const onMain = await git('merge-base', '--is-ancestor', tagCommit, MAIN_REF);
  if (onMain.status === 0) {
    record(
      '1',
      'pass',
      `The tag is on main: ${tagCommit} is an ancestor of ${MAIN_REF}.`,
    );
  } else {
    record(
      '1',
      'fail',
      onMain.status === 1
        ? `The tag is not on main: ${tagCommit} is not an ancestor of ${MAIN_REF}.`
        : 'Cannot tell whether the tag is on main.',
      said(onMain),
    );
  }

  // 2. What the pack job runs or reads, for the maintainer to read.
  if (!baseKnown) {
    record(
      '2',
      'skip',
      'Not shown: there is no previous release to compare with.',
    );
  } else {
    const stat = await git(
      ...DIFF,
      `refs/tags/${base}`,
      tagRef,
      '--',
      ...PACK_INPUTS,
    );
    if (stat.status !== 0) {
      record('2', 'fail', 'git diff failed.', said(stat));
    } else {
      const changed = lines(stat.stdout);
      record(
        '2',
        'read',
        `Read what the pack job runs or reads, changed since ${base}. This command does not judge it.`,
        [
          ...(changed.length > 0 ? changed : ['(no changes)']),
          'Expect the version in both package.json files, and pnpm-lock.yaml when dependencies changed.',
          `Read every other change with git diff refs/tags/${base} ${tagRef} -- <path>; in package.json look at scripts (prepack, postpack), files, publishConfig, and packageManager.`,
        ],
      );
    }
  }

  // gh and npm run in a folder of their own, which also takes the tarballs.
  folder = makeFolder();

  // 3. The push of the tag started the run that staged.
  const runs = await exec(
    'gh',
    [
      'run',
      'list',
      '--repo',
      GITHUB_REPOSITORY,
      '--workflow',
      'release.yml',
      '--event',
      'push',
      '--commit',
      tagCommit,
      '--limit',
      '100',
      '--json',
      'event,headBranch,headSha,conclusion,status,url',
    ],
    { cwd: folder },
  );
  if (runs.status !== 0) {
    record('3', 'fail', 'gh run list failed.', said(runs));
  } else {
    const {
      status: outcome,
      title,
      details,
    } = evaluateRuns(runs.stdout, {
      version,
      tagCommit,
    });
    record('3', outcome, title, details);
  }

  // 4. Exactly one staged version, with the version and the dist-tag.
  const view = await exec(
    'npm',
    ['view', PACKAGE_NAME, 'versions', 'dist-tags', '--json', ...NPM_REGISTRY],
    { cwd: folder },
  );
  const staged = await exec(
    'npm',
    ['stage', 'list', PACKAGE_NAME, '--json', ...NPM_REGISTRY],
    { cwd: folder },
  );
  if (view.status !== 0 || staged.status !== 0) {
    record('4', 'fail', 'npm view or npm stage list failed.', [
      ...(view.status !== 0 ? said(view) : []),
      ...(staged.status !== 0 ? said(staged) : []),
    ]);
  } else {
    const {
      status: outcome,
      title,
      details,
    } = evaluateStaged(view.stdout, staged.stdout, { version, stageId });
    record('4', outcome, title, details);
  }

  // 5. The staged tarball has the contents of your own pack of the tag.
  if (!setupPassed) {
    record(
      '5',
      'skip',
      'Not run: the checkout is not as the setup requires, so a difference could come from it.',
    );
    return done();
  }
  const stagedFolder = join(folder, 'staged');
  const localFolder = join(folder, 'local');
  mkdirSync(stagedFolder);
  mkdirSync(localFolder);
  const download = await exec(
    'npm',
    ['stage', 'download', stageId, ...NPM_REGISTRY],
    {
      cwd: stagedFolder,
    },
  );
  const pack = await exec('pnpm', ['pack', '--pack-destination', localFolder], {
    cwd: join(root, PACKAGE_DIR),
  });
  const after = await git('status', '--porcelain');
  if (download.status !== 0 || pack.status !== 0) {
    record('5', 'fail', 'npm stage download or pnpm pack failed.', [
      ...(download.status !== 0 ? said(download) : []),
      ...(pack.status !== 0 ? said(pack) : []),
    ]);
    return done();
  }
  if (after.status !== 0 || after.stdout.trim() !== '') {
    record('5', 'fail', 'pnpm pack left changes in the checkout.', said(after));
    return done();
  }
  const localName = tarballName(PACKAGE_NAME, version);
  let stagedFiles;
  try {
    stagedFiles = readOnly(
      stagedFolder,
      localName.replace(/\.tgz$/, `-${stageId}.tgz`),
      'The staged tarball',
    );
  } catch (error) {
    record(
      '5',
      'fail',
      'The staged tarball is not what a pack of this package contains. Reject the version.',
      [error.message],
    );
    return done();
  }
  let localFiles;
  try {
    localFiles = readOnly(localFolder, localName, 'Your pack');
  } catch (error) {
    record('5', 'fail', 'Your own pack cannot be read. Check the setup.', [
      error.message,
    ]);
    return done();
  }
  const differences = compareContents(stagedFiles, localFiles);
  if (differences.length > 0) {
    record(
      '5',
      'fail',
      'The staged tarball (first) does not have the contents of your pack of the tag (second). Check the setup first.',
      differences,
    );
  } else {
    record(
      '5',
      'pass',
      `The staged tarball has the contents of your pack of the tag, ${stagedFiles.size} files.`,
    );
  }
  return done();
}

const LABELS = { pass: 'PASS', fail: 'FAIL', read: 'READ', skip: 'SKIP' };

/** The report of `verifyStaged` for the terminal. */
export function format({ results, passed, folder }, { version, stageId }) {
  const report = [`${PACKAGE_NAME} ${version}, stage ${stageId}`, ''];
  for (const { check, status, title, details } of results) {
    const where = check === 'setup' ? 'Setup' : `Check ${check}`;
    report.push(`${LABELS[status]}  ${where}: ${title}`);
    report.push(...details.map((detail) => `      ${detail}`));
  }
  if (folder !== undefined) {
    report.push('', `The tarballs of this run are in ${folder}.`);
  }
  report.push(
    '',
    passed
      ? 'Every check that this command decides passed. Check 2 is yours: read the diff above. Then approve on npmjs.com yourself; this command approved nothing.'
      : 'Not every check passed. Do not approve on this result: AGENTS.md, section "Releasing", says what each check means and what to do.',
  );
  return report.join('\n');
}

if (isMain(import.meta.url)) {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  try {
    const result = await verifyStaged({
      ...options,
      cwd: process.cwd(),
      toolsDir: fileURLToPath(new URL('.', import.meta.url)),
    });
    console.log(format(result, options));
    process.exit(result.passed ? 0 : 1);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
