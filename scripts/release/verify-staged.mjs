#!/usr/bin/env node
// The checks before a maintainer approves a staged release, as one command.
// AGENTS.md, section "Releasing", gives the steps around it on release day,
// and says what each check means.
//
// Run it with the release scripts of a separate clone of your own, checked
// out by the anchor's hash:
//   node <clone>/scripts/release/verify-staged.mjs <version> <stage-id> --commit <released commit> [--anchor <commit>]
// --commit is the commit that `make release` tagged on your machine.
//
// No git tag is trusted: anyone with write access to the repository can
// create or move one.
// - The previous release is the highest version below <version> that npm
//   lists as published; only an approved publish adds one.
// - When npm has provenance for it, the provenance names the commit that the
//   release workflow ran on. That commit is the anchor, the tag of the
//   previous release must point to it, and the clone must be at it.
// - A version published by hand has no provenance. Then you name the commit
//   that you reviewed with --anchor. The command says that this anchor is
//   your own statement; it cannot verify it.
// - The tag under review must point to the commit that you released.
// The release scripts that run must be those of the anchor, file by file,
// compared by content with the anchor's objects in their clone, at the
// start and again at the end. The clone must be a clone of its own: no
// worktree, no borrowed objects. Every git command runs without hooks,
// without fsmonitor, and without replace references. A failure of the
// clone, the anchor, the scripts, or the released commit stops the command,
// and then it prints only that failure.
//
// For check 5 it reads the staged tarball first, then sets up a checkout of
// the released commit of its own exactly as the release workflow's pack job
// does: it refuses a tree with anything but regular files and folders
// (check-tree.mjs) before it reads the tree, and Volto comes from its own
// repository at the tag that mrs.developer.json names (volto.mjs). Then it
// packs it: Volto at the tag that mrs.developer.json pins, an
// install without scripts for the package, and the pack of pack.mjs, which
// runs no script and loads no pnpmfile. The tools start in the root of the
// checkout, with the root as pnpm's workspace root, and the tree chooses
// nothing of what runs, except what the gate compares with the anchor: the
// root's .pnpmfile.cjs, which the install needs, and the root's settings
// that name pnpm or code for the install. Nothing of a dependency runs.
//
// It only reads: git, which fetches origin into the clone and Volto into
// its own checkout, `gh run list`, `npm view`, `npm stage list`,
// `npm stage download`, the registry's provenance of the previous release,
// and corepack's pnpm for the install and the pack. It never approves,
// rejects, or publishes anything. It prints the result of each check and
// exits with 1 unless every check that it can decide passes. Check 2 is not
// one of them: it prints the diff of what the pack job runs or reads since
// the anchor, and only you can judge it.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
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
import { treeProblems } from './check-tree.mjs';
import { VOLTO_URL, readVoltoTag } from './volto.mjs';
import {
  COREPACK_SETTINGS,
  GIT_SETTINGS,
  absolutePath,
  pack as packPackage,
  toolEnv,
} from './pack.mjs';
import { compareContents, readTarball, sameData } from './tarball.mjs';

export { COREPACK_SETTINGS };

// What the pack job of the workflow, or your own setup and pack, runs or
// reads: the paths of check 2. make install runs the Makefile.
export const PACK_INPUTS = [
  '.github/workflows/release.yml',
  'scripts/release',
  '.pnpmfile.cjs',
  '.npmrc',
  '.corepack.env',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'mrs.developer.json',
  'Makefile',
  'package.json',
  `${PACKAGE_DIR}/package.json`,
  `${PACKAGE_DIR}/.npmrc`,
  `${PACKAGE_DIR}/.npmignore`,
  `${PACKAGE_DIR}/.gitignore`,
];

// What the first release through the workflow takes from the reviewed commit.
const RELEASE_TOOLS = ['.github/workflows/release.yml', 'scripts/release'];

// The version that the registry created when the package was first staged.
const STUB_VERSION = '0.0.0-stage';

const REPOSITORY = `https://github.com/${GITHUB_REPOSITORY}`;
const WORKFLOW = '.github/workflows/release.yml';
const SLSA = 'https://slsa.dev/provenance/v1';
const ATTESTATIONS = `${REGISTRY}-/npm/v1/attestations/`;

// A stage ID as npm checks it.
const STAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A full commit hash, SHA-1 or SHA-256. A name could be a tag or a branch.
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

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

// Options for every git command: no hooks, no fsmonitor program, no replace
// references that could stand in for objects, and no index written back.
// Every git command also runs without the user's and the system's
// configuration (GIT_SETTINGS) and without the shell's GIT_ variables, so
// that no filter driver, URL rewrite, or other command of theirs runs on a
// tree that they did not choose. What git cannot be told to ignore: the
// repository's own configuration otherwise, and the flags in its index
// (skip-worktree, assume-unchanged), which is why the working tree is
// compared by content.
const GIT_OPTIONS = [
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '--no-replace-objects',
  '--no-optional-locks',
];

// git never runs an external diff program or a text conversion.
const DIFF = ['diff', '--stat', '--no-ext-diff', '--no-textconv'];

// The commands of the pack job of .github/workflows/release.yml, after `git`
// and `corepack`; a test compares them with the workflow. They run in the
// checkout. The pack is pack.mjs, which the workflow runs too.
export const PACK_JOB = {
  voltoInit: ['init', '--quiet', 'core'],
  voltoFetch: (url, tag) => [
    '-C',
    'core',
    'fetch',
    '--quiet',
    '--depth',
    '1',
    '--',
    url,
    `+refs/tags/${tag}:refs/tags/${tag}`,
  ],
  voltoCheckout: (tag) => [
    '-C',
    'core',
    '-c',
    'advice.detachedHead=false',
    'checkout',
    '--quiet',
    '--detach',
    `refs/tags/${tag}^{commit}`,
  ],
  install: [
    'pnpm',
    'install',
    '--frozen-lockfile',
    '--ignore-scripts',
    '--filter',
    PACKAGE_NAME,
  ],
};

// What the tree still decides of the code that check 5 runs, all in the
// root: .pnpmfile.cjs, which the install loads because the lockfile records
// its checksum and it gives pnpm Volto's catalog; the settings that can name
// a pnpmfile or config dependencies for the install (.npmrc,
// pnpm-workspace.yaml, and the field pnpm of package.json); and the fields
// of package.json that choose pnpm (packageManager, devEngines). Read as
// data. When any of them changed since the anchor, check 5 runs nothing of
// the commit until the maintainer passes --reviewed-pack-code. Nothing else
// of the tree decides what runs: the tools start in the root, with the root
// as pnpm's workspace root, the pack loads no pnpmfile, no script runs, and
// corepack reads no .corepack.env.
export const PACK_CODE_FILES = [
  '.pnpmfile.cjs',
  '.npmrc',
  'pnpm-workspace.yaml',
];
export const PACK_CODE_FIELDS = ['packageManager', 'devEngines', 'pnpm'];
const MANIFESTS = ['package.json'];

export const USAGE =
  'Usage: node <clone>/scripts/release/verify-staged.mjs <version> <stage-id> --commit <released commit> [--anchor <commit>] [--reviewed-pack-code]';

export class UsageError extends Error {}

/**
 * The version, the stage ID, the released commit, the anchor if named, and
 * whether the maintainer has read the changes of the pack code.
 */
export function parseArguments(args) {
  const options = {};
  const positional = [];
  let reviewedPackCode = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--reviewed-pack-code') {
      reviewedPackCode = true;
    } else if (arg === '--commit' || arg === '--anchor') {
      if (args[index + 1] === undefined) {
        throw new UsageError(`${arg} needs a commit hash. ${USAGE}`);
      }
      options[arg.slice(2)] = args[index + 1];
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`${arg} is not an option. ${USAGE}`);
    } else {
      positional.push(arg);
    }
  }
  const [version, stageId, ...extra] = positional;
  const { commit, anchor } = options;
  if (!version || !stageId || extra.length > 0 || !commit) {
    throw new UsageError(USAGE);
  }
  if (prereleaseOf(version) === null) {
    throw new UsageError(
      `${version} is not a version such as 1.2.3 or 1.2.3-alpha.4. ${USAGE}`,
    );
  }
  if (!STAGE_ID.test(stageId)) {
    throw new UsageError(
      `${stageId} is not a stage ID, a UUID as npm stage list prints it. ${USAGE}`,
    );
  }
  for (const [name, value] of [
    ['--commit', commit],
    ['--anchor', anchor],
  ]) {
    if (value !== undefined && !COMMIT.test(value)) {
      throw new UsageError(
        `${name} ${value} is not a full commit hash. Name commits by their hash, never by a tag or a branch. ${USAGE}`,
      );
    }
  }
  return { version, stageId, commit, anchor, reviewedPackCode };
}

/**
 * Runs a command without a shell and without input, in `env` if given, and
 * resolves with its exit status (null when it could not run), its output,
 * and its errors.
 */
export function run(command, args, { cwd, env = process.env }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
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

/** A JSON document of the registry, read over HTTPS. */
export async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(`The registry answered ${response.status} for ${url}.`);
  }
  return response.json();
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
 * The previous release: the highest version below `version` that the
 * registry lists, leaving out the registry's stub version.
 */
export function previousRelease(versions, version) {
  return versions
    .filter(
      (published) =>
        published !== STUB_VERSION &&
        prereleaseOf(published) !== null &&
        compareVersions(published, version) < 0,
    )
    .sort(compareVersions)
    .at(-1);
}

/**
 * The commit that npm's provenance of `version` names, from the
 * attestations that the registry serves for it. The provenance must be of
 * this package and version, of the tarball with `integrity`, and of this
 * repository's release workflow, run for the tag of the version. Throws with
 * the reason otherwise. The Sigstore signature is not verified here: the
 * registry serves the attestation, and a writer of the repository cannot
 * change it after the publish.
 */
export function readProvenance(attestations, { version, integrity }) {
  const provenance = (attestations?.attestations ?? []).find(
    (attestation) => attestation?.predicateType === SLSA,
  );
  const payload = provenance?.bundle?.dsseEnvelope?.payload;
  if (typeof payload !== 'string') {
    throw new Error(`The attestations of ${version} hold no SLSA provenance.`);
  }
  const statement = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
  const [subject] = statement?.subject ?? [];
  const name = `pkg:npm/${encodeURIComponent(PACKAGE_NAME.split('/')[0])}/${PACKAGE_NAME.split('/')[1]}@${version}`;
  if (subject?.name !== name) {
    throw new Error(
      `The provenance of ${version} is of ${subject?.name}, not of ${name}.`,
    );
  }
  const digest = Buffer.from(
    String(integrity).replace(/^sha512-/, ''),
    'base64',
  ).toString('hex');
  if (subject?.digest?.sha512 !== digest) {
    throw new Error(
      `The provenance of ${version} is not the tarball that npm lists: its digest is ${subject?.digest?.sha512}, the registry's integrity is ${integrity}.`,
    );
  }
  const build = statement?.predicate?.buildDefinition;
  const { repository, path, ref } = build?.externalParameters?.workflow ?? {};
  const cannot = `The provenance of ${version} cannot be the anchor:`;
  if (repository !== REPOSITORY) {
    throw new Error(
      `${cannot} its workflow ran in ${repository}, not in ${REPOSITORY}.`,
    );
  }
  if (path !== WORKFLOW) {
    throw new Error(`${cannot} its workflow ${path} is not ${WORKFLOW}.`);
  }
  if (ref !== `refs/tags/${version}`) {
    throw new Error(`${cannot} its ref ${ref} is not refs/tags/${version}.`);
  }
  const commit = build?.resolvedDependencies?.[0]?.digest?.gitCommit;
  if (typeof commit !== 'string' || !COMMIT.test(commit)) {
    throw new Error(`The provenance of ${version} names no commit.`);
  }
  return { commit, repository, path, ref };
}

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
 * dist-tag rule computes from the registry's versions and dist-tags
 * (`registry`, as `parseRegistryView` reads them). On success it also
 * returns the staged item.
 */
export function evaluateStaged(registry, stagedText, { version, stageId }) {
  let expected;
  try {
    expected = distTag(version, registry.versions);
    const backwards = backwardsMessage(version, expected, registry.distTags);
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
  const others = [
    ...new Set(
      staged
        .filter((item) => item?.packageName !== PACKAGE_NAME)
        .map((item) => String(item?.packageName)),
    ),
  ];
  if (others.length > 0) {
    return {
      status: 'fail',
      title: `npm stage list lists staged versions of another package: ${others.join(', ')}.`,
      details,
    };
  }
  if (staged.length !== 1) {
    return {
      status: 'fail',
      title: `npm lists ${staged.length} staged versions of ${PACKAGE_NAME}, not exactly one.`,
      details,
    };
  }
  const [item] = staged;
  const problems = [];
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
    item,
  };
}

function readJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

// The paths of a tree, as `git ls-tree -r -z` lists them, with their mode
// and object.
function parseTree(text) {
  const tree = new Map();
  for (const entry of text.split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t');
    const [mode, , hash] = entry.slice(0, tab).split(' ');
    tree.set(entry.slice(tab + 1), { mode, hash });
  }
  return tree;
}

// The files below `folder`, relative to it, with `/` between the parts.
function filesBelow(folder, prefix = '') {
  return readdirSync(join(folder, prefix), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      return entry.isDirectory() ? filesBelow(folder, path) : [path];
    },
  );
}

/**
 * The differences between the working tree at `root` and `tree`, read by
 * content: each tracked file and its executable bit, and each file in the
 * reach of the pack (`reach`, paths or folders) that the tree does not have.
 * Index flags and exclude files do not hide anything from this.
 */
function workingTreeDifferences(root, tree, reach, hashOf) {
  const differences = [];
  for (const [path, { mode, hash }] of tree) {
    const full = join(root, path);
    let stat;
    try {
      stat = lstatSync(full);
    } catch {
      differences.push(`${path} is missing`);
      continue;
    }
    const content = stat.isSymbolicLink()
      ? readlinkSync(full, { encoding: 'buffer' })
      : stat.isFile()
        ? readFileSync(full)
        : null;
    if (
      content === null ||
      stat.isSymbolicLink() !== (mode === '120000') ||
      hashOf(content) !== hash
    ) {
      differences.push(`${path} differs from the commit`);
    } else if (
      stat.isFile() &&
      ((stat.mode & 0o111) !== 0) !== (mode === '100755')
    ) {
      differences.push(`${path} has another mode than in the commit`);
    }
  }
  const visit = (path) => {
    let stat;
    try {
      stat = lstatSync(join(root, path));
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      for (const name of readdirSync(join(root, path))) {
        if (name !== 'node_modules') visit(`${path}/${name}`);
      }
    } else if (!tree.has(path)) {
      differences.push(`${path} is not in the commit, and the pack reads it`);
    }
  };
  reach.forEach(visit);
  return differences;
}

/**
 * What the pack reads besides the pack inputs: the folders and files of the
 * `files` field of the package's manifest, and the problems with entries
 * whose files this command cannot list, such as a pattern. A negated entry
 * only takes files away.
 */
export function packReach(files) {
  const reach = [...PACK_INPUTS];
  const problems = [];
  for (const entry of Array.isArray(files) ? files : []) {
    if (typeof entry !== 'string' || entry.startsWith('!')) continue;
    if (/[*?[\]{}]/.test(entry)) {
      problems.push(
        `The files field of ${PACKAGE_DIR}/package.json has the pattern ${entry}, whose untracked files this command cannot find.`,
      );
    } else {
      reach.push(`${PACKAGE_DIR}/${entry}`);
    }
  }
  return { reach, problems };
}

// The release scripts in `folder` by name: each file's blob hash, or that
// it is a symbolic link, which could lead out of the folder.
function scriptsIn(folder, hashOf) {
  return new Map(
    filesBelow(folder).map((name) => {
      const full = join(folder, name);
      return [
        name,
        lstatSync(full).isSymbolicLink()
          ? 'a symbolic link'
          : hashOf(readFileSync(full)),
      ];
    }),
  );
}

/**
 * Runs the checks for `version`, staged as `stageId` and released as the
 * commit `commit`, with the release scripts in `toolsDir`, the folder
 * scripts/release of a separate clone at the anchor. `anchor` is the commit
 * named with --anchor, if any; `reviewedPackCode` is --reviewed-pack-code. `exec` runs a command, see `run`;
 * `fetchJson` reads the registry's provenance; `makeFolder(prefix)` creates
 * an empty folder. Resolves with the result of each check, whether every
 * check that this command decides passed, and the folders of the tarballs.
 */
export async function verifyStaged({
  version,
  stageId,
  commit,
  anchor,
  reviewedPackCode = false,
  toolsDir,
  exec = run,
  fetchJson: readJson = fetchJson,
  makeFolder = (prefix) => mkdtempSync(join(tmpdir(), prefix)),
  // Where Volto is fetched from: always VOLTO_URL, but for tests.
  voltoUrl = VOLTO_URL,
}) {
  const results = [];
  const folders = {};
  const record = (check, status, title, details = []) => {
    results.push({ check, status, title, details });
  };
  // The folder in which npm and gh ran holds nothing worth keeping.
  const done = () => {
    if (folders.npm !== undefined) {
      rmSync(folders.npm, { recursive: true, force: true });
    }
    return {
      results,
      passed: results.every(({ status }) => status !== 'fail'),
      folders,
    };
  };
  // A failure of the clone, the anchor, the release scripts, or the released
  // commit ends the run, and only that failure is printed: what came before
  // may come from scripts that are not the anchor's.
  const stop = (title, details = []) => {
    results.length = 0;
    record('setup', 'fail', title, details);
    return done();
  };
  // Every command gets a PATH without relative entries: an entry such as
  // ./node_modules/.bin would find a dependency's executable in a checkout.
  const shellEnv = { ...process.env, PATH: absolutePath(process.env.PATH) };
  const gitEnv = {
    ...Object.fromEntries(
      Object.entries(shellEnv).filter(([key]) => !key.startsWith('GIT_')),
    ),
    ...GIT_SETTINGS,
  };
  const gitIn =
    (where) =>
    (...args) =>
      exec('git', [...GIT_OPTIONS, ...args], { cwd: where, env: gitEnv });

  // The clone of the release scripts: a clone of its own.
  const tools = realpathSync(toolsDir);
  const top = await gitIn(tools)('rev-parse', '--show-toplevel');
  if (top.status !== 0) {
    return stop(
      `The release scripts in ${tools} are not in a git clone. Run them from a separate clone, so that they can be compared with the anchor.`,
      said(top),
    );
  }
  const clone = realpathSync(top.stdout.trim());
  if (relative(clone, tools) !== join('scripts', 'release')) {
    return stop(
      `The release scripts must be the folder scripts/release of their clone, ${clone}.`,
    );
  }
  const cloneGit = gitIn(clone);
  const directories = await cloneGit(
    'rev-parse',
    '--path-format=absolute',
    '--git-dir',
    '--git-common-dir',
  );
  if (directories.status !== 0) {
    return stop(
      'Cannot find the git directory of the clone of the release scripts.',
      said(directories),
    );
  }
  const [gitDir, commonDir] = lines(directories.stdout).map((path) =>
    realpathSync(path),
  );
  if (gitDir !== commonDir) {
    return stop(
      `The release scripts run from a worktree, whose git directory, hooks, and configuration are those of ${commonDir}. Make a separate clone, see AGENTS.md.`,
    );
  }
  if (existsSync(join(commonDir, 'objects', 'info', 'alternates'))) {
    return stop(
      `The clone of the release scripts borrows objects from another repository (${join(commonDir, 'objects', 'info', 'alternates')}). Make a clone without --shared or --reference.`,
    );
  }
  const objectFormat = await cloneGit('rev-parse', '--show-object-format');
  // sha1 or sha256, both names that Node's crypto knows.
  const hashOf = (content) =>
    createHash(objectFormat.stdout.trim())
      .update(`blob ${content.length}\0`)
      .update(content)
      .digest('hex');
  // Read before anything else runs, and again at the end.
  const running = scriptsIn(tools, hashOf);
  record(
    'setup',
    'pass',
    `The release scripts run from ${clone}, a clone of its own: its git directory and its objects are its own.`,
  );
  const origin = await cloneGit('remote', 'get-url', 'origin');
  const originUrl = origin.stdout.trim();
  if (origin.status !== 0 || !ORIGIN.test(originUrl)) {
    return stop(
      `origin of the clone of the release scripts must be github.com/${GITHUB_REPOSITORY}. It is ${originUrl || 'not set'}.`,
      origin.status === 0 ? [] : said(origin),
    );
  }
  const fetched = await cloneGit('fetch', 'origin', '--tags');
  if (fetched.status !== 0) {
    return stop(
      'git fetch origin --tags failed in the clone of the release scripts. It also fails when a tag of the clone differs from the tag on origin.',
      said(fetched),
    );
  }
  record(
    'setup',
    'pass',
    `Fetched the branches and tags of origin, ${originUrl}, into the clone of the release scripts.`,
  );

  // The previous release, from the registry, and the anchor.
  folders.npm = makeFolder('verify-staged-npm-');
  const npm = (...args) =>
    exec('npm', [...args, ...NPM_REGISTRY], {
      cwd: folders.npm,
      env: shellEnv,
    });
  const view = await npm(
    'view',
    PACKAGE_NAME,
    'versions',
    'dist-tags',
    '--json',
  );
  if (view.status !== 0) {
    return stop('npm view failed.', said(view));
  }
  let registry;
  try {
    registry = parseRegistryView(view.stdout);
  } catch (error) {
    return stop(error.message);
  }
  const previous = previousRelease(registry.versions, version);
  if (previous === undefined) {
    return stop(`npm lists no published version below ${version}.`);
  }
  record(
    'setup',
    'pass',
    `The previous release is ${previous}, the highest version below ${version} that npm lists as published. A git tag alone is no release.`,
  );
  const dist = await npm(
    'view',
    `${PACKAGE_NAME}@${previous}`,
    'dist',
    '--json',
  );
  const distJson = parseJson(dist.stdout).value;
  // Every published version has an integrity; the provenance must match it.
  if (dist.status !== 0 || typeof distJson?.integrity !== 'string') {
    return stop(`npm view of ${previous} failed.`, said(dist));
  }
  let anchorCommit;
  const hasProvenance = distJson.attestations?.provenance !== undefined;
  const provenanceUrl = distJson.attestations?.url;
  if (hasProvenance) {
    if (!String(provenanceUrl).startsWith(ATTESTATIONS)) {
      return stop(
        `npm names the attestations of ${previous} at ${provenanceUrl}, not below ${ATTESTATIONS}.`,
      );
    }
    let provenance;
    try {
      provenance = readProvenance(await readJson(provenanceUrl), {
        version: previous,
        integrity: distJson.integrity,
      });
    } catch (error) {
      return stop(error.message);
    }
    if (anchor !== undefined && anchor !== provenance.commit) {
      return stop(
        `You named the anchor ${anchor} with --anchor, but npm's provenance of ${previous} names ${provenance.commit}.`,
      );
    }
    const tagged = await cloneGit(
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/tags/${previous}^{commit}`,
    );
    // A missing tag prints nothing.
    if (tagged.stdout.trim() !== provenance.commit) {
      return stop(
        `The tag ${previous} was moved or removed: it points to ${tagged.stdout.trim() || 'nothing'}, but npm's provenance of ${previous} names ${provenance.commit}.`,
      );
    }
    anchorCommit = provenance.commit;
    record(
      'setup',
      'pass',
      `npm's provenance of ${previous} names commit ${anchorCommit}, run by ${WORKFLOW} of ${REPOSITORY} for ${provenance.ref}, and the tag ${previous} points to it. This commit is the anchor, and the clone of the release scripts is at it.`,
      [
        'The provenance is read from the registry; its Sigstore signature is not verified by this command.',
      ],
    );
  } else {
    if (anchor === undefined) {
      return stop(
        `${previous} has no provenance on npm: it was published by hand. Name the commit that you reviewed with --anchor <commit>.`,
      );
    }
    anchorCommit = anchor;
    record(
      'setup',
      'read',
      `The anchor is commit ${anchorCommit}, which you named with --anchor: your own statement, not verified by this command. ${previous} has no provenance on npm. The clone of the release scripts is at the anchor.`,
    );
  }
  const known = await cloneGit('cat-file', '-e', `${anchorCommit}^{commit}`);
  if (known.status !== 0) {
    return stop(
      `The clone of the release scripts does not have the anchor ${anchorCommit}.`,
      said(known),
    );
  }
  const head = (await cloneGit('rev-parse', 'HEAD')).stdout.trim();
  if (head !== anchorCommit) {
    return stop(
      `The clone of the release scripts is at ${head}, not at the anchor ${anchorCommit}. Check it out by the anchor's hash, see AGENTS.md.`,
    );
  }

  // The release scripts that run, by content.
  const listing = await cloneGit(
    'ls-tree',
    '-r',
    '-z',
    anchorCommit,
    '--',
    'scripts/release',
  );
  const anchorScripts = new Map(
    [...parseTree(listing.stdout)].map(([path, entry]) => [
      path.slice('scripts/release/'.length),
      entry.hash,
    ]),
  );
  const scriptDifferences = [
    ...[...running].flatMap(([name, hash]) => {
      if (!anchorScripts.has(name)) return [`${name} is not in the anchor`];
      if (hash === 'a symbolic link') return [`${name} is a symbolic link`];
      return hash === anchorScripts.get(name) ? [] : [`${name} differs`];
    }),
    ...[...anchorScripts.keys()]
      .filter((name) => !running.has(name))
      .map((name) => `${name} is missing`),
  ];
  if (scriptDifferences.length > 0) {
    return stop(
      `The release scripts that run differ from those of the anchor ${anchorCommit}. Make a new clone, checked out by the anchor's hash.`,
      scriptDifferences,
    );
  }
  record(
    'setup',
    'pass',
    `The release scripts that run are those of the anchor, file by file (${running.size} file${running.size === 1 ? '' : 's'}).`,
  );

  // The released commit: the tag under review, as origin has it, points to
  // it, and it lies above the anchor.
  const tagged = await cloneGit(
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/tags/${version}^{commit}`,
  );
  if (tagged.stdout.trim() !== commit) {
    return stop(
      `The tag ${version} on origin points to ${tagged.stdout.trim() || 'nothing'}, not to the commit that you released, ${commit}.`,
    );
  }
  record(
    'setup',
    'pass',
    `The tag ${version} on origin points to ${commit}, the commit that you released.`,
  );
  const above = await cloneGit(
    'merge-base',
    '--is-ancestor',
    anchorCommit,
    commit,
  );
  if (above.status !== 0) {
    return stop(
      `The anchor ${anchorCommit} is not an ancestor of the commit that you released, ${commit}.`,
      said(above),
    );
  }
  if (!hasProvenance) {
    const sameTools = await cloneGit(
      ...DIFF,
      anchorCommit,
      commit,
      '--',
      ...RELEASE_TOOLS,
    );
    if (sameTools.status !== 0 || sameTools.stdout.trim() !== '') {
      return stop(
        'The commit that you released must have the same .github/workflows/release.yml and scripts/release as the anchor, the commit that you reviewed.',
        said(sameTools),
      );
    }
    record(
      'setup',
      'pass',
      'The commit that you released has the same .github/workflows/release.yml and scripts/release as the anchor.',
    );
  }
  record(
    'setup',
    'pass',
    `The anchor ${anchorCommit} is an ancestor of the commit that you released.`,
  );

  // 1. The commit is on main.
  const onMain = await cloneGit(
    'merge-base',
    '--is-ancestor',
    commit,
    MAIN_REF,
  );
  if (onMain.status === 0) {
    record(
      '1',
      'pass',
      `The commit is on main: ${commit} is an ancestor of ${MAIN_REF}.`,
    );
  } else {
    record(
      '1',
      'fail',
      onMain.status === 1
        ? `The commit is not on main: ${commit} is not an ancestor of ${MAIN_REF}.`
        : 'Cannot tell whether the commit is on main.',
      said(onMain),
    );
  }

  // 2. Every file that changed since the anchor, for the maintainer to read;
  // * marks what the pack job runs or reads.
  const stat = await cloneGit(
    ...DIFF,
    '--no-renames',
    '--stat=1000,1000',
    anchorCommit,
    commit,
  );
  const inputs = await cloneGit(
    'diff',
    '--name-only',
    '--no-renames',
    '--no-ext-diff',
    '--no-textconv',
    anchorCommit,
    commit,
    '--',
    ...PACK_INPUTS,
  );
  if (stat.status !== 0 || inputs.status !== 0) {
    record('2', 'fail', 'git diff failed.', [...said(stat), ...said(inputs)]);
  } else {
    const marked = new Set(lines(inputs.stdout));
    const changed = lines(stat.stdout).map((line) => {
      const path = line.split(' | ')[0].trim();
      return `${marked.has(path) ? '*' : ' '} ${line.trim()}`;
    });
    record(
      '2',
      'read',
      `Read what changed since the anchor ${anchorCommit}; * marks what the pack job runs or reads. This command does not judge it.`,
      [
        ...(changed.length > 0 ? changed : ['(no changes)']),
        'Expect the version in both package.json files, CHANGELOG.md in the root and in the package, the news fragments that the release removed, and pnpm-lock.yaml when dependencies changed.',
        `Read every other change with git diff ${anchorCommit} ${commit} -- <path>; in package.json look at files, publishConfig, packageManager, and the dependencies.`,
      ],
    );
  }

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
      commit,
      '--limit',
      '100',
      '--json',
      'event,headBranch,headSha,conclusion,status,url',
    ],
    { cwd: folders.npm, env: shellEnv },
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
      tagCommit: commit,
    });
    record('3', outcome, title, details);
  }

  // 4. Exactly one staged version, with the version and the dist-tag.
  const staged = await npm('stage', 'list', PACKAGE_NAME, '--json');
  let stagedItem;
  if (staged.status !== 0) {
    record('4', 'fail', 'npm stage list failed.', said(staged));
  } else {
    const {
      status: outcome,
      title,
      details,
      item,
    } = evaluateStaged(registry, staged.stdout, { version, stageId });
    stagedItem = item;
    record('4', outcome, title, details);
  }

  // 5. The staged tarball has the contents of your own pack of the commit.
  try {
    await packAndCompare();
  } finally {
    for (const folder of [folders.checkout, folders.corepack]) {
      if (folder !== undefined) {
        rmSync(folder, { recursive: true, force: true });
      }
    }
    delete folders.checkout;
    delete folders.corepack;
  }

  // A second look at the release scripts: a change during the run, such as
  // one by the commit's code in the pack, fails it.
  const now = scriptsIn(tools, hashOf);
  const changedScripts = [...new Set([...running.keys(), ...now.keys()])]
    .filter((name) => running.get(name) !== now.get(name))
    .map((name) => `${name} differs`);
  if (changedScripts.length > 0) {
    record(
      'setup',
      'fail',
      'The release scripts changed during the run. Do not trust this run: make a new clone.',
      changedScripts,
    );
  }
  return done();

  async function packAndCompare() {
    // The gate: nothing of the commit runs while what decides which pnpm
    // runs, or which code of the commit the install runs, changed since the
    // anchor and the maintainer has not said that he read those changes. The
    // lockfile changes with dependencies; the install and the pack run no
    // script, so no code of a dependency runs, and check 2 shows it.
    const packCode = await cloneGit(
      'diff',
      '--name-only',
      '--no-ext-diff',
      '--no-textconv',
      anchorCommit,
      commit,
      '--',
      ...PACK_CODE_FILES,
    );
    if (packCode.status !== 0) {
      record(
        '5',
        'fail',
        'Not run: cannot tell whether the pack code changed since the anchor.',
        said(packCode),
      );
      return;
    }
    const changedCode = lines(packCode.stdout);
    for (const path of MANIFESTS) {
      const [before, after] = await Promise.all(
        [anchorCommit, commit].map(
          async (at) =>
            parseJson(
              (await cloneGit('cat-file', 'blob', `${at}:${path}`)).stdout,
            ).value,
        ),
      );
      for (const field of PACK_CODE_FIELDS) {
        if (
          !sameData(
            JSON.stringify(before?.[field] ?? null),
            JSON.stringify(after?.[field] ?? null),
          )
        ) {
          changedCode.push(`${path}: ${field}`);
        }
      }
    }
    const gateNotes = [];
    if (changedCode.length > 0 && !reviewedPackCode) {
      record(
        '5',
        'fail',
        'Not run: what decides which pnpm runs, or which code of the commit the install runs, changed since the anchor. Read these changes in check 2, then run the command again with --reviewed-pack-code.',
        changedCode,
      );
      return;
    }
    if (changedCode.length > 0) {
      gateNotes.push(
        `With --reviewed-pack-code you confirmed that you read the changes of: ${changedCode.join(', ')}.`,
      );
    }
    const lockfile = await cloneGit(
      'diff',
      '--name-only',
      '--no-ext-diff',
      '--no-textconv',
      anchorCommit,
      commit,
      '--',
      'pnpm-lock.yaml',
    );
    if (lines(lockfile.stdout).length > 0) {
      gateNotes.push(
        'pnpm-lock.yaml changed since the anchor; the install and the pack run no script, so no code of a dependency runs, and check 2 shows the change.',
      );
    }

    const manifest = await cloneGit(
      'cat-file',
      'blob',
      `${commit}:${PACKAGE_DIR}/package.json`,
    );
    const { reach, problems } = packReach(
      parseJson(manifest.stdout).value?.files,
    );
    if (problems.length > 0) {
      record(
        '5',
        'fail',
        'This command cannot tell which files the pack reads.',
        problems,
      );
      return;
    }

    // The staged tarball, read and checked before any code of the commit
    // runs.
    folders.download = makeFolder('verify-staged-download-');
    const download = await exec(
      'npm',
      ['stage', 'download', stageId, ...NPM_REGISTRY],
      { cwd: folders.download, env: shellEnv },
    );
    if (download.status !== 0) {
      record('5', 'fail', 'npm stage download failed.', said(download));
      return;
    }
    const stagedName = tarballName(PACKAGE_NAME, version).replace(
      /\.tgz$/,
      `-${stageId}.tgz`,
    );
    const downloaded = readdirSync(folders.download);
    if (downloaded.length !== 1 || downloaded[0] !== stagedName) {
      record(
        '5',
        'fail',
        `npm stage download wrote other files than this command expects, ${stagedName} alone. It cannot tell which file is the staged tarball; look into ${folders.download}.`,
        [`The folder holds: ${downloaded.join(', ') || 'nothing'}.`],
      );
      return;
    }
    const stagedPath = join(folders.download, stagedName);
    const stagedBytes = readFileSync(stagedPath);
    const stagedSha1 = createHash('sha1').update(stagedBytes).digest('hex');
    const notes = [];
    const shasum = stagedItem?.shasum;
    if (typeof shasum === 'string' && /^[0-9a-f]{40}$/.test(shasum)) {
      if (shasum !== stagedSha1) {
        record(
          '5',
          'fail',
          `The downloaded tarball is not the staged one: its SHA-1 is ${stagedSha1}, npm stage list names ${shasum}. Do not approve on this download.`,
        );
        return;
      }
      notes.push(
        `The downloaded tarball has the SHA-1 that npm stage list names, ${shasum}.`,
      );
    } else {
      notes.push(
        'npm stage list gave no shasum of 40 hexadecimal digits for this stage, so the downloaded bytes are taken as they are.',
      );
    }
    let stagedFiles;
    try {
      stagedFiles = readTarball(stagedBytes);
    } catch (error) {
      record(
        '5',
        'fail',
        'The staged tarball is not what a pack of this package contains. Reject the version.',
        [error.message],
      );
      return;
    }

    // A checkout of the released commit of its own, set up as the release
    // workflow's pack job sets it up.
    folders.checkout = makeFolder('verify-staged-checkout-');
    const checkout = join(folders.checkout, 'plone-glossary');
    const checkoutGit = gitIn(checkout);
    const cloned = await gitIn(folders.checkout)(
      'clone',
      '--quiet',
      '--no-local',
      '--no-checkout',
      clone,
      checkout,
    );
    const checkedOut =
      cloned.status === 0
        ? await checkoutGit('checkout', '--quiet', '--detach', commit)
        : cloned;
    if (checkedOut.status !== 0) {
      record(
        '5',
        'fail',
        'The checkout of the released commit failed.',
        said(checkedOut),
      );
      return;
    }
    // Before anything reads the tree: only regular files and folders, as
    // git's tree of the commit and the working tree show them.
    const treeRefused = await treeProblems({
      dir: checkout,
      git: (args) => checkoutGit(...args),
      folders: [PACKAGE_DIR],
    });
    if (treeRefused.length > 0) {
      record(
        '5',
        'fail',
        'The released commit holds symbolic links, submodules, or other entries than regular files and folders, which a release refuses: a link can make a step read or run something else than the tree. Reject the version.',
        treeRefused,
      );
      return;
    }
    let voltoTag;
    try {
      voltoTag = readVoltoTag(checkout);
    } catch (error) {
      record(
        '5',
        'fail',
        `The released commit pins no Volto that a release can fetch: ${error.message} mrs.developer.json must be a JSON file that names Volto at ${VOLTO_URL} and a version as its tag. Reject the version, and release a fixed one.`,
      );
      return;
    }
    for (const step of [
      PACK_JOB.voltoInit,
      PACK_JOB.voltoFetch(voltoUrl, voltoTag),
      PACK_JOB.voltoCheckout(voltoTag),
    ]) {
      const answer = await checkoutGit(...step);
      if (answer.status !== 0) {
        record(
          '5',
          'fail',
          `Fetching Volto ${voltoTag} from ${voltoUrl} failed.`,
          said(answer),
        );
        return;
      }
    }
    const coreRefused = await treeProblems({
      dir: join(checkout, 'core'),
      git: (args) => gitIn(join(checkout, 'core'))(...args),
    });
    if (coreRefused.length > 0) {
      record(
        '5',
        'fail',
        `Volto ${voltoTag} in core/ holds symbolic links, submodules, or other entries than regular files and folders, which a release refuses.`,
        coreRefused,
      );
      return;
    }
    const volto = readJsonFile(
      join(checkout, 'core', 'packages', 'volto', 'package.json'),
    )?.version;
    if (volto !== voltoTag) {
      record(
        '5',
        'fail',
        `core/ must hold Volto ${voltoTag}, which mrs.developer.json pins, but holds ${volto}.`,
      );
      return;
    }

    // Only now does code of the commit run: the root's .pnpmfile.cjs, in the
    // install, by the pnpm that packageManager pins by its hash. corepack and
    // pnpm get PATH and HOME of the shell, the settings of toolEnv, and a
    // new, empty home, so that corepack downloads the pinned pnpm and checks
    // it against its hash: corepack 0.36 reuses a pnpm it has downloaded
    // before without checking that hash.
    folders.corepack = makeFolder('verify-staged-corepack-');
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      COREPACK_HOME: folders.corepack,
    };
    const install = await exec('corepack', PACK_JOB.install, {
      cwd: checkout,
      env: toolEnv(env, checkout),
    });
    if (install.status !== 0) {
      record('5', 'fail', 'pnpm install failed.', said(install));
      return;
    }
    folders.pack = makeFolder('verify-staged-pack-');
    let pack;
    try {
      pack = await packPackage({
        root: checkout,
        destination: folders.pack,
        exec,
        env,
      });
    } catch (error) {
      record('5', 'fail', 'The pack failed.', [error.message]);
      return;
    }
    if (pack.status !== 0) {
      record('5', 'fail', 'pnpm pack failed.', said(pack));
      return;
    }
    const untouched =
      existsSync(stagedPath) &&
      readdirSync(folders.download).length === 1 &&
      readFileSync(stagedPath).equals(stagedBytes);
    if (!untouched) {
      record(
        '5',
        'fail',
        `The setup or the pack changed the downloaded staged tarball in ${folders.download}. The commit's code reaches outside its checkout: reject the version, and read check 2.`,
      );
      return;
    }
    const tree = await cloneGit('ls-tree', '-r', '-z', '--full-tree', commit);
    const status = await checkoutGit(
      'status',
      '--porcelain',
      '--untracked-files=all',
    );
    const changes = [
      ...(status.status === 0 ? lines(status.stdout) : said(status)),
      ...workingTreeDifferences(
        checkout,
        parseTree(tree.stdout),
        reach,
        hashOf,
      ),
    ];
    if (changes.length > 0) {
      record(
        '5',
        'fail',
        'The setup or the pack changed the checkout.',
        changes,
      );
      return;
    }
    const localName = tarballName(PACKAGE_NAME, version);
    const packed = readdirSync(folders.pack);
    let localFiles;
    try {
      if (packed.length !== 1 || packed[0] !== localName) {
        throw new Error(
          `Your pack should be ${localName} alone in ${folders.pack}, the folder holds: ${packed.join(', ') || 'nothing'}.`,
        );
      }
      localFiles = readTarball(readFileSync(join(folders.pack, localName)));
    } catch (error) {
      record('5', 'fail', 'Your own pack cannot be read.', [error.message]);
      return;
    }
    const differences = compareContents(stagedFiles, localFiles);
    if (differences.length > 0) {
      record(
        '5',
        'fail',
        'The staged tarball (first) does not have the contents of your pack of the commit (second).',
        differences,
      );
      return;
    }
    record(
      '5',
      'pass',
      `The staged tarball, read before any code of the commit ran, has the contents of your pack of the commit, ${stagedFiles.size} files.`,
      [
        ...notes,
        ...gateNotes,
        `The pack ran in a checkout of ${commit} of its own, with Volto ${voltoTag} at the tag that mrs.developer.json pins, installed with ${PACK_JOB.install.join(' ')}, by the pnpm that packageManager pins, which corepack downloaded into a new home and checked.`,
        'It copied README.md and LICENSE into the package and packed from the root with pnpm --dir packages/plone-glossary pack, without scripts and without a pnpmfile: no code of the commit or of a dependency ran in the pack.',
        "Of the commit, only the root's .pnpmfile.cjs ran, in the install. It, and the root's settings that could name other code for the install, are what the gate compares with the anchor and --reviewed-pack-code confirms.",
      ],
    );
  }
}

const LABELS = { pass: 'PASS', fail: 'FAIL', read: 'READ' };

/** The report of `verifyStaged` for the terminal. */
export function format({ results, passed, folders }, { version, stageId }) {
  const report = [`${PACKAGE_NAME} ${version}, stage ${stageId}`, ''];
  for (const { check, status, title, details } of results) {
    const where = check === 'setup' ? 'Setup' : `Check ${check}`;
    report.push(`${LABELS[status]}  ${where}: ${title}`);
    report.push(...details.map((detail) => `      ${detail}`));
  }
  if (folders.download !== undefined) {
    report.push('', `The downloaded staged tarball is in ${folders.download}.`);
  }
  if (folders.pack !== undefined) {
    report.push(`Your pack is in ${folders.pack}.`);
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
