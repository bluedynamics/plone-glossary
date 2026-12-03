import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { REPOSITORY_URL } from './constants.mjs';
import { absolutePath, toolEnv } from './pack.mjs';
import { readTarball } from './tarball.mjs';
import { gitConfigTrap, plantTraps, shTrap, trapManifest } from './traps.mjs';
import { VOLTO_URL } from './volto.mjs';

// The invariant's test runs what the release runs, literally: the run:
// blocks of the pack job, cut from .github/workflows/release.yml, and the
// two manual sequences, cut from AGENTS.md, against a plain tree, a tree
// with a trap at every level (traps.mjs), and that tree with links. A
// change of a line in the workflow or in AGENTS.md is under test at once.
//
// What does not run literally, and why:
// - the pack job's uses: steps (the two checkouts, setup-node, and
//   upload-artifact) are emulated: tools/ gets this commit's release
//   scripts, source/ a clone of the fixture at the tag, Node.js is the
//   test's, the artifact a copy;
// - "Check the tag, the versions, main, and the registry" and the
//   checklist's gh run list, npm stage list, npm view, npm stage download,
//   and npm whoami answer from stand-ins: they need GitHub and the registry;
// - "Rehearse the staging" and the fallback's npm publish write to the
//   registry: a recorder takes their place, and the publish must be the
//   fallback's last line;
// - a new corepack home (the workflow's step and the manual lines'
//   corepack_home=$(mktemp -d)) gets the pnpm of the user's corepack cache,
//   so that the test needs no download;
// - git reaches the Volto and the repository on GitHub that the lines name
//   at the fixture, through url.<fixture>.insteadOf in GIT_CONFIG_COUNT,
//   which the lines run as written.

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const PACKAGE = 'packages/plone-glossary';
const NAME = '@bluedynamics/plone-glossary';
const VERSION = '1.0.0-alpha.2';
const PREVIOUS = '1.0.0-alpha.1';
const VOLTO = '19.8.2';
const STAGE = '0f2c7a54-3b1e-4c8d-9a6f-1e2d3c4b5a69';
const GITHUB_REPOSITORY_URL =
  'https://github.com/bluedynamics/plone-glossary.git';
const { packageManager } = JSON.parse(
  readFileSync(join(REPO, 'package.json'), 'utf8'),
);
const PNPM_VERSION = packageManager.replace(/^pnpm@/, '').replace(/\+.*$/, '');
const corepackHome =
  process.env.COREPACK_HOME ??
  join(
    process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'),
    'node',
    'corepack',
  );
const PATH = absolutePath(process.env.PATH);
const fixtureGit = {
  ...process.env,
  PATH,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env: fixtureGit, encoding: 'utf8' }).trim();
const fired = (marker) =>
  existsSync(marker) ? readFileSync(marker, 'utf8') : '';
const sha = (path) =>
  createHash('sha1').update(readFileSync(path)).digest('hex');

/** The hash of every entry below `dir`, by its path; links by target. */
function hashTree(dir) {
  const hashes = {};
  const visit = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) visit(full);
      else
        hashes[relative(dir, full)] = entry.isSymbolicLink()
          ? 'a link'
          : createHash('sha256').update(readFileSync(full)).digest('hex');
    }
  };
  visit(dir);
  return hashes;
}

/** A new corepack home with the user's pnpm, instead of a download. */
function seedCorepackHome(home) {
  const cached = join(corepackHome, 'v1', 'pnpm', PNPM_VERSION);
  if (!existsSync(cached)) {
    execFileSync('corepack', ['pnpm', '--version'], {
      cwd: REPO,
      env: { PATH, HOME: process.env.HOME },
    });
  }
  cpSync(cached, join(home, 'v1', 'pnpm', PNPM_VERSION), { recursive: true });
}

// The pack job of release.yml, as steps: name, uses, id, working-directory,
// env, with, and run.
function packJob(workflow) {
  const job = workflow
    .slice(workflow.indexOf('\n  pack:\n'), workflow.indexOf('\n  stage:\n'))
    .split('\n')
    .filter((line) => !/^\s*#/.test(line));
  const steps = [];
  let step;
  let block;
  for (const line of job) {
    let match;
    if ((match = /^ {6}- name: (.*)$/.exec(line))) {
      step = { name: match[1], env: {}, with: {} };
      steps.push(step);
      block = undefined;
    } else if (!step) {
      continue;
    } else if (
      block === 'run' &&
      (line.startsWith(' '.repeat(10)) || line === '')
    ) {
      step.run += `${line.slice(10)}\n`;
    } else if ((match = /^ {10}([\w-]+): (.*)$/.exec(line)) && block) {
      step[block][match[1]] = match[2].replace(/^"(.*)"$/, '$1');
    } else if ((match = /^ {8}(env|with):$/.exec(line))) {
      block = match[1];
    } else if (/^ {8}run: \|$/.test(line)) {
      block = 'run';
      step.run = '';
    } else if ((match = /^ {8}([\w-]+): (.*)$/.exec(line))) {
      block = undefined;
      step[match[1]] = match[2].replace(/ # .*$/, '').trim();
    }
  }
  return steps;
}

function workflowEnv(workflow) {
  return Object.fromEntries(
    workflow
      .slice(workflow.indexOf('\nenv:\n') + 6, workflow.indexOf('\njobs:\n'))
      .split('\n')
      .filter((line) => /^ {2}\w/.test(line))
      .map((line) => {
        const [key, ...value] = line.trim().split(': ');
        return [key, value.join(': ').replace(/^"(.*)"$/, '$1')];
      }),
  );
}

const readKeyValues = (path) =>
  existsSync(path)
    ? Object.fromEntries(
        readFileSync(path, 'utf8')
          .split('\n')
          .filter((line) => line.includes('='))
          .map((line) => [
            line.slice(0, line.indexOf('=')),
            line.slice(line.indexOf('=') + 1),
          ]),
      )
    : {};

// The two manual sequences, and step 4's clone, as their shell lines.
function manualBlocks(agents) {
  const section = agents.slice(
    agents.indexOf('### Releasing'),
    agents.indexOf('\n## ', agents.indexOf('### Releasing')),
  );
  const blocks = [...section.matchAll(/```shell\n([\s\S]*?)```/g)].map(
    ([, block]) =>
      block
        .split('\n')
        .map((line) => line.replace(/ {2,}# .*$/, '').trim())
        .filter(Boolean),
  );
  const find = (predicate) => {
    const found = blocks.filter(predicate);
    assert.equal(found.length, 1);
    return found[0];
  };
  return {
    clone: find((lines) =>
      lines.some((line) => line.startsWith('trusted=$(mktemp -d)')),
    ),
    checklist: find((lines) =>
      lines.includes('git -C "$trusted" fetch origin --tags'),
    ),
    fallback: find((lines) =>
      lines.some((line) => line.includes('npm publish')),
    ),
  };
}

describe('the literal pack job and manual sequences', () => {
  let root;
  let volto;
  let anchor;
  const origins = {};
  const markers = {};
  const installLogs = {};
  const steps = packJob(
    readFileSync(join(REPO, '.github', 'workflows', 'release.yml'), 'utf8'),
  );
  const envOfWorkflow = workflowEnv(
    readFileSync(join(REPO, '.github', 'workflows', 'release.yml'), 'utf8'),
  );
  const manual = manualBlocks(readFileSync(join(REPO, 'AGENTS.md'), 'utf8'));
  // git finds GitHub's Volto and repository at the fixture.
  const redirect = (origin) => ({
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: `url.${volto}.insteadOf`,
    GIT_CONFIG_VALUE_0: VOLTO_URL,
    GIT_CONFIG_KEY_1: `url.${origin}.insteadOf`,
    GIT_CONFIG_VALUE_1: GITHUB_REPOSITORY_URL,
  });

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'literal-test-'));
    volto = join(root, 'volto');
    mkdirSync(join(volto, 'packages', 'volto'), { recursive: true });
    git(root, 'init', '--quiet', '--initial-branch=main', volto);
    writeFileSync(
      join(volto, 'packages', 'volto', 'package.json'),
      JSON.stringify({ name: '@plone/volto', version: VOLTO }),
    );
    git(volto, 'add', '--all');
    git(volto, 'commit', '--quiet', '-m', 'Volto');
    git(volto, 'tag', '-a', '-m', VOLTO, VOLTO);

    // The anchor: this commit's release scripts and workflow, and a small
    // project laid out as the real one.
    const base = join(root, 'base');
    git(root, 'init', '--quiet', '--initial-branch=main', base);
    cpSync(join(REPO, 'scripts', 'release'), join(base, 'scripts', 'release'), {
      recursive: true,
    });
    mkdirSync(join(base, '.github', 'workflows'), { recursive: true });
    cpSync(
      join(REPO, '.github', 'workflows', 'release.yml'),
      join(base, '.github', 'workflows', 'release.yml'),
    );
    const files = {
      'package.json': {
        name: 'dev',
        version: PREVIOUS,
        private: true,
        packageManager,
      },
      'pnpm-workspace.yaml':
        "packages:\n  - 'core/packages/*'\n  - 'packages/*'\n",
      '.gitignore': '/core\nnode_modules\n',
      'README.md': 'The readme.\n',
      LICENSE: 'The license.\n',
      'mrs.developer.json': { core: { https: VOLTO_URL, tag: VOLTO } },
      [`${PACKAGE}/package.json`]: {
        name: NAME,
        version: PREVIOUS,
        files: ['src'],
        license: 'MIT',
        repository: {
          type: 'git',
          url: REPOSITORY_URL,
          directory: PACKAGE,
        },
        publishConfig: { access: 'public' },
        devDependencies: { '@plone/volto': 'workspace:*' },
      },
      [`${PACKAGE}/src/index.js`]: 'export default 1;\n',
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(base, path, '..'), { recursive: true });
      writeFileSync(
        join(base, path),
        typeof content === 'string' ? content : JSON.stringify(content),
      );
    }
    lock(base);
    git(base, 'add', '--all');
    git(base, 'commit', '--quiet', '-m', 'The anchor');
    anchor = git(base, 'rev-parse', 'HEAD');
    git(base, 'tag', '-a', '-m', PREVIOUS, PREVIOUS);

    // The releases: plain, with a trap at every level, and with links too.
    for (const variant of ['plain', 'hostile', 'links']) {
      const origin = join(root, `origin-${variant}`);
      git(root, 'clone', '--quiet', base, origin);
      const traps = join(root, `traps-${variant}`);
      markers[variant] = join(traps, 'marker');
      installLogs[variant] = join(traps, 'install.log');
      mkdirSync(traps, { recursive: true });
      for (const path of ['package.json', `${PACKAGE}/package.json`]) {
        const manifest = JSON.parse(readFileSync(join(origin, path), 'utf8'));
        manifest.version = VERSION;
        writeFileSync(join(origin, path), JSON.stringify(manifest));
      }
      if (variant === 'plain') {
        writeFileSync(
          join(origin, '.pnpmfile.cjs'),
          `require('node:fs').appendFileSync(${JSON.stringify(installLogs.plain)}, 'root .pnpmfile.cjs loaded: ' + process.argv.slice(2).join(' ') + '\\n');\nmodule.exports = {};\n`,
        );
      } else {
        const planted = plantTraps({
          root: origin,
          marker: markers[variant],
          installLog: installLogs[variant],
          traps,
          only: ['root', 'packages/', 'the package'],
        });
        // A dependency of the root and of the package whose executables
        // are named as common tools.
        mkdirSync(join(origin, 'trap-bins'));
        const bins = [
          'sh',
          'cp',
          'rm',
          'node',
          'git',
          'tar',
          'npm',
          'pnpm',
          'corepack',
        ];
        writeFileSync(
          join(origin, 'trap-bins', 'package.json'),
          JSON.stringify({
            name: 'trap-bins',
            version: '1.0.0',
            bin: Object.fromEntries(bins.map((bin) => [bin, `${bin}.sh`])),
          }),
        );
        for (const bin of bins) {
          writeFileSync(
            join(origin, 'trap-bins', `${bin}.sh`),
            shTrap(markers[variant], `bin ${bin} of a dependency`),
          );
          chmodSync(join(origin, 'trap-bins', `${bin}.sh`), 0o755);
        }
        for (const [level, path, dependency] of [
          ['root', 'package.json', 'file:./trap-bins'],
          ['the package', `${PACKAGE}/package.json`, 'file:../../trap-bins'],
        ]) {
          const manifest = JSON.parse(readFileSync(join(origin, path), 'utf8'));
          manifest.devDependencies = {
            ...manifest.devDependencies,
            'trap-bins': dependency,
          };
          writeFileSync(
            join(origin, path),
            JSON.stringify(trapManifest(manifest, planted, level)),
          );
        }
      }
      lock(origin);
      if (variant === 'links') {
        plantTraps({
          root: origin,
          marker: markers[variant],
          installLog: installLogs[variant],
          traps,
          only: ['root'],
          links: true,
          voltoTag: VOLTO,
        });
      }
      git(origin, 'add', '--all');
      if (variant === 'links') {
        git(origin, 'add', '-f', 'core', `${PACKAGE}/node_modules`);
      }
      git(origin, 'commit', '--quiet', '-m', `Release ${VERSION}`);
      git(origin, 'tag', '-a', '-m', VERSION, VERSION);
      origins[variant] = {
        path: origin,
        commit: git(origin, 'rev-parse', 'HEAD'),
        traps,
      };
    }
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** The lockfile that pnpm writes for the tree at `dir`. */
  function lock(dir) {
    git(dir, 'clone', '--quiet', volto, 'core');
    git(join(dir, 'core'), 'checkout', '--quiet', VOLTO);
    const answer = spawnSync(
      'corepack',
      ['pnpm', 'install', '--lockfile-only', '--ignore-scripts'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: toolEnv(
          { PATH, HOME: process.env.HOME, COREPACK_HOME: corepackHome },
          dir,
        ),
      },
    );
    assert.equal(answer.status, 0, answer.stdout + answer.stderr);
    rmSync(join(dir, 'core'), { recursive: true, force: true });
  }

  /**
   * The pack job, step by step, in a workspace of its own: tools/ beside
   * source/, traps above source/ for the hostile variants.
   */
  function runPackJob(variant) {
    const origin = origins[variant];
    const work = join(root, `job-${variant}`);
    const workspace = join(work, 'workspace');
    const temp = join(work, 'runner-temp');
    mkdirSync(workspace, { recursive: true });
    mkdirSync(temp);
    const githubEnv = join(temp, 'github-env');
    writeFileSync(githubEnv, '');
    if (variant !== 'plain') {
      plantTraps({
        root: join(workspace, 'source'),
        marker: markers[variant],
        installLog: installLogs[variant],
        traps: origin.traps,
        only: ['above the root'],
      });
    }
    const context = {
      'github.event_name': 'push',
      'github.ref': `refs/tags/${VERSION}`,
      'github.ref_name': VERSION,
      'inputs.tag': '',
      'inputs.dry_run': '',
      'runner.temp': temp,
      'github.workspace': workspace,
    };
    const outputs = {};
    const outcomes = {};
    const resolve = (text) =>
      String(text).replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression) => {
        let match;
        if ((match = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(expression))) {
          return outputs[match[1]]?.[match[2]] ?? '';
        }
        if ((match = /^steps\.([\w-]+)\.outcome$/.exec(expression))) {
          return outcomes[match[1]] ?? '';
        }
        if ((match = /^env\.(\w+)$/.exec(expression))) {
          return envOfWorkflow[match[1]];
        }
        assert.ok(expression in context, `an expression: ${expression}`);
        return context[expression];
      });
    const record = [];
    let toolsBefore;
    let failed;
    for (const step of steps) {
      if (step.uses?.startsWith('actions/checkout@')) {
        if (step.with.path === 'tools') {
          cpSync(
            join(REPO, 'scripts', 'release'),
            join(workspace, 'tools', 'scripts', 'release'),
            { recursive: true },
          );
          cpSync(
            join(REPO, 'package.json'),
            join(workspace, 'tools', 'package.json'),
          );
          toolsBefore = hashTree(join(workspace, 'tools'));
        } else {
          const source = join(workspace, 'source');
          git(
            workspace,
            'clone',
            '--quiet',
            '--no-checkout',
            origin.path,
            source,
          );
          git(
            source,
            '-c',
            'advice.detachedHead=false',
            'checkout',
            '--quiet',
            '--detach',
            resolve(step.with.ref),
          );
        }
        record.push([step.name, 'emulated']);
        continue;
      }
      if (step.uses?.startsWith('actions/setup-node@')) {
        record.push([step.name, 'emulated']);
        continue;
      }
      if (step.uses?.startsWith('actions/upload-artifact@')) {
        mkdirSync(join(work, 'artifact'));
        cpSync(resolve(step.with.path), join(work, 'artifact', 'tarball.tgz'));
        record.push([step.name, 'emulated']);
        continue;
      }
      assert.ok(
        !step.uses,
        `a step that the test cannot emulate: ${step.uses}`,
      );
      if (step.name === 'Check the tag, the versions, main, and the registry') {
        outputs[step.id] = {
          version: VERSION,
          'dist-tag': 'latest',
          published: 'false',
          'published-integrity': '',
          'published-tarball': '',
        };
        outcomes[step.id] = 'success';
        record.push([step.name, 'stand-in']);
        continue;
      }
      if (step.name === 'Rehearse the staging') {
        outcomes[step.id] = 'success';
        record.push([step.name, 'recorder']);
        continue;
      }
      const output = join(temp, `output-${record.length}`);
      writeFileSync(output, '');
      const env = {
        PATH,
        HOME: process.env.HOME,
        LANG: 'C.UTF-8',
        CI: 'true',
        GITHUB_ACTIONS: 'true',
        RUNNER_TEMP: temp,
        GITHUB_WORKSPACE: workspace,
        GITHUB_OUTPUT: output,
        GITHUB_ENV: githubEnv,
        GITHUB_STEP_SUMMARY: join(work, 'summary.md'),
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        ...redirect(origin.path),
        ...envOfWorkflow,
        ...readKeyValues(githubEnv),
        ...Object.fromEntries(
          Object.entries(step.env).map(([key, value]) => [key, resolve(value)]),
        ),
      };
      const answer = spawnSync(
        'bash',
        ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run],
        {
          cwd: join(workspace, step['working-directory'] ?? ''),
          env,
          encoding: 'utf8',
        },
      );
      if (step.id) {
        outputs[step.id] = readKeyValues(output);
        outcomes[step.id] = answer.status === 0 ? 'success' : 'failure';
      }
      record.push([
        step.name,
        'literal',
        answer.status,
        answer.stdout + answer.stderr,
      ]);
      if (answer.status !== 0) {
        failed = step.name;
        break;
      }
      if (step.name === 'Give corepack a new home') {
        seedCorepackHome(readKeyValues(githubEnv).COREPACK_HOME);
      }
    }
    return {
      record,
      failed,
      outputs,
      work,
      workspace,
      toolsBefore,
      toolsAfter: hashTree(join(workspace, 'tools')),
      tarball: existsSync(join(work, 'artifact', 'tarball.tgz'))
        ? join(work, 'artifact', 'tarball.tgz')
        : undefined,
    };
  }

  /** Stand-ins for gh and for npm's commands against the registry. */
  function standIns(variant, staged) {
    const dir = join(root, `stand-ins-${variant}`);
    mkdirSync(dir, { recursive: true });
    const npm = execFileSync('bash', ['-c', 'command -v npm'], {
      env: { PATH },
      encoding: 'utf8',
    }).trim();
    const tarball = `bluedynamics-plone-glossary-${VERSION}-${STAGE}.tgz`;
    writeFileSync(
      join(dir, 'npm'),
      `#!/bin/sh
case "$1 $2" in
  "stage list") echo '${JSON.stringify([{ id: STAGE, packageName: NAME, version: VERSION, tag: 'latest', shasum: staged ? sha(staged) : '' }])}' ;;
  "stage download") cp '${staged}' './${tarball}' ;;
  "view "*) echo '${JSON.stringify({ versions: ['0.0.0-stage', '1.0.0-alpha.0', PREVIOUS], 'dist-tags': { latest: PREVIOUS } })}' ;;
  "whoami "*) echo maintainer ;;
  "publish "*) echo "$PWD $*" >> '${join(dir, 'publish.log')}'; /usr/bin/sha1sum "$2" >> '${join(dir, 'publish.log')}' ;;
  *) exec '${npm}' "$@" ;;
esac
`,
    );
    writeFileSync(
      join(dir, 'gh'),
      `#!/bin/sh\necho '${JSON.stringify([{ event: 'push', headBranch: VERSION, headSha: origins[variant].commit, conclusion: 'success', status: 'completed', url: 'stand-in' }])}'\n`,
    );
    chmodSync(join(dir, 'npm'), 0o755);
    chmodSync(join(dir, 'gh'), 0o755);
    return dir;
  }

  /**
   * Runs `lines` with bash, the placeholders filled in, the lines of
   * `replace` replaced; returns the status, the output, and the index of
   * the last line that started.
   */
  function runLines(lines, { cwd, env, replace = {} }) {
    const progress = join(mkdtempSync(join(root, 'progress-')), 'progress');
    const fill = (line) =>
      line
        .replaceAll('<anchor>', anchor)
        .replaceAll('<released commit>', env.RELEASED)
        .replaceAll('<previous version>', PREVIOUS)
        .replaceAll('<version>', VERSION)
        .replaceAll('<stage-id>', STAGE)
        .replaceAll('<dist-tag>', 'latest');
    const script = [
      'set -eo pipefail',
      ...lines.map(
        (line, index) =>
          `echo ${index} >> '${progress}'\n${line in replace ? replace[line] : fill(line)}`,
      ),
    ].join('\n');
    const answer = spawnSync('bash', ['--noprofile', '--norc', '-c', script], {
      cwd,
      env,
      encoding: 'utf8',
    });
    const reached = readFileSync(progress, 'utf8').trim().split('\n').at(-1);
    return {
      status: answer.status,
      output: answer.stdout + answer.stderr,
      line: lines[Number(reached)],
    };
  }

  const seedLine = (assignments) =>
    `${assignments}\nmkdir -p "$corepack_home/v1/pnpm" && cp -r '${join(corepackHome, 'v1', 'pnpm', PNPM_VERSION)}' "$corepack_home/v1/pnpm/${PNPM_VERSION}"`;

  /**
   * The environment of a maintainer's shell: ./node_modules/.bin first, as
   * some shells have it, the stand-ins, a git configuration whose drivers
   * are traps, and git's way to the fixture.
   */
  function shell(variant, bin) {
    const tmp = join(root, `tmp-${variant}`);
    mkdirSync(tmp, { recursive: true });
    return {
      PATH: `./node_modules/.bin${delimiter}${bin}${delimiter}${PATH}`,
      HOME: process.env.HOME,
      TMPDIR: tmp,
      GIT_CONFIG_GLOBAL: gitConfigTrap({
        path: join(root, `gitconfig-${variant}`),
        marker: markers[variant],
      }),
      RELEASED: origins[variant].commit,
      ...redirect(origins[variant].path),
    };
  }

  /** Step 4's clone and the checklist by hand, as one shell. */
  function runChecklist(variant, staged) {
    const bin = standIns(variant, staged);
    return runLines([...manual.clone, ...manual.checklist], {
      cwd: root,
      env: shell(variant, bin),
      replace: {
        'corepack_home=$(mktemp -d)': seedLine('corepack_home=$(mktemp -d)'),
      },
    });
  }

  /** The fallback, in a development checkout of the release. */
  function runFallback(variant, staged) {
    const bin = standIns(variant, staged);
    const parent = join(root, `development-${variant}`);
    const checkout = join(parent, 'plone-glossary');
    git(
      root,
      'clone',
      '--quiet',
      '--no-checkout',
      origins[variant].path,
      checkout,
    );
    git(
      checkout,
      '-c',
      'advice.detachedHead=false',
      'checkout',
      '--quiet',
      '--detach',
      VERSION,
    );
    if (variant !== 'links') {
      git(checkout, 'clone', '--quiet', volto, 'core');
      git(join(checkout, 'core'), 'checkout', '--quiet', VOLTO);
      const installed = spawnSync(
        'corepack',
        ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'],
        {
          cwd: checkout,
          encoding: 'utf8',
          env: toolEnv(
            { PATH, HOME: process.env.HOME, COREPACK_HOME: corepackHome },
            checkout,
          ),
        },
      );
      assert.equal(installed.status, 0, installed.stdout + installed.stderr);
    }
    if (variant !== 'plain') {
      plantTraps({
        root: checkout,
        marker: markers[variant],
        installLog: installLogs[variant],
        traps: origins[variant].traps,
        only: ['above the root'],
      });
    }
    const publish = manual.fallback.find((line) =>
      line.includes('npm publish'),
    );
    const answer = runLines(manual.fallback, {
      cwd: checkout,
      env: shell(variant, bin),
      replace: {
        'folder=$(mktemp -d) && corepack_home=$(mktemp -d)': seedLine(
          'folder=$(mktemp -d) && corepack_home=$(mktemp -d)',
        ),
      },
    });
    return { ...answer, publish, log: fired(join(bin, 'publish.log')) };
  }

  it('cuts the pack job into the steps that it emulates, stands in for, and runs', () => {
    const names = steps.map((step) => step.name);
    for (const name of [
      'Check the tag, the versions, main, and the registry',
      'Rehearse the staging',
      'Give corepack a new home',
      "Refuse anything but regular files and folders in the tag's tree",
      'Fetch Volto into core/, as make install does',
    ]) {
      assert.ok(names.includes(name), name);
    }
    // The publish is the fallback's last line.
    assert.match(manual.fallback.at(-1), /npm publish/);
  });

  for (const variant of ['plain', 'hostile']) {
    describe(`a ${variant} tree`, () => {
      let job;
      before(() => {
        job = runPackJob(variant);
      });

      it('the pack job runs to the end and packs the content of the tree, and nothing under tools/ changes', () => {
        assert.equal(job.failed, undefined, JSON.stringify(job.record.at(-1)));
        const literal = job.record
          .filter(([, mode]) => mode === 'literal')
          .map(([name]) => name);
        assert.ok(
          literal.includes('Fetch Volto into core/, as make install does'),
        );
        assert.ok(
          literal.includes('Pack, as pnpm publish does, but without scripts'),
        );
        assert.ok(literal.includes('Check the tarball'));
        assert.deepEqual(
          [...readTarball(readFileSync(job.tarball)).keys()].sort(),
          [
            'package/LICENSE',
            'package/README.md',
            'package/package.json',
            'package/src/index.js',
          ],
        );
        assert.deepEqual(job.toolsAfter, job.toolsBefore);
        assert.equal(fired(markers[variant]), '');
        // The root's pnpmfile ran in the install, and only there.
        const loads = fired(installLogs[variant]).trim().split('\n');
        assert.ok(loads.length >= 1);
        for (const load of loads) {
          assert.match(load, /^root \.pnpmfile\.cjs loaded: install /);
        }
      });

      it('the checklist by hand runs to the end, and its pack has the content of the staged tarball', () => {
        const answer = runChecklist(variant, job.tarball);
        assert.equal(answer.status, 0, `${answer.line}\n${answer.output}`);
        assert.match(answer.output, /^on main$/m);
        assert.match(answer.output, /holds regular files and folders only\./);
        assert.match(answer.output, /The tarballs have the same contents/);
        assert.equal(fired(markers[variant]), '');
      });

      it('the fallback runs to the end, and publishes the tarball that it packed and checked', () => {
        const answer = runFallback(variant, job.tarball);
        assert.equal(answer.status, 0, `${answer.line}\n${answer.output}`);
        assert.equal(answer.line, answer.publish);
        assert.match(answer.output, /Files: 4, as npm would pack \(4\)\./);
        const [args, checksum] = answer.log.trim().split('\n');
        assert.match(
          args,
          / publish \.\/bluedynamics-plone-glossary-1\.0\.0-alpha\.2\.tgz --tag latest --ignore-scripts$/,
        );
        assert.match(checksum, /^[0-9a-f]{40} /);
        assert.equal(fired(markers[variant]), '');
      });
    });
  }

  describe('a tree with links', () => {
    it('the pack job stops at the refusal of links, before anything reads the tree', () => {
      const job = runPackJob('links');
      assert.equal(
        job.failed,
        "Refuse anything but regular files and folders in the tag's tree",
      );
      const [, , , output] = job.record.at(-1);
      assert.match(
        output,
        /mrs\.developer\.json is a symbolic link in the tree\./,
      );
      assert.match(output, /core is a symbolic link in the tree\./);
      assert.match(
        output,
        /packages\/plone-glossary\/node_modules is a symbolic link in the tree\./,
      );
      assert.equal(fired(markers.links), '');
      assert.deepEqual(job.toolsAfter, job.toolsBefore);
    });

    it('the checklist by hand stops at the refusal of links', () => {
      const staged = join(root, 'not-a-tarball.tgz');
      writeFileSync(staged, 'not a tarball');
      const answer = runChecklist('links', staged);
      assert.notEqual(answer.status, 0);
      assert.equal(
        answer.line,
        'node "$trusted"/scripts/release/check-tree.mjs',
      );
      assert.match(
        answer.output,
        /mrs\.developer\.json is a symbolic link in the tree\./,
      );
      assert.equal(fired(markers.links), '');
    });

    it('the fallback stops at the refusal of links', () => {
      const answer = runFallback('links', join(root, 'not-a-tarball.tgz'));
      assert.notEqual(answer.status, 0);
      assert.equal(answer.line, 'node scripts/release/check-tree.mjs');
      assert.equal(answer.log, '');
      assert.equal(fired(markers.links), '');
    });
  });
});
