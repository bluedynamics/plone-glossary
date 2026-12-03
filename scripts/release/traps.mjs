// A test fixture for the invariant of the release: between the checkout of
// the released commit and the finished tarball, no code of that commit and
// no code of a dependency runs, and the tools take no instruction from the
// tree about what to execute. The tree decides content only.
//
// plantTraps fills a checkout with a trap at every level that a tool looks
// at for configuration or code: the folder above the root, the root,
// packages/, and the package's folder. Each trap has an id. When it runs it
// appends "TRAP <id> | <what>" to the marker file; a trap that steers a tool
// instead of running code makes the tool fail in a way that names it. After
// a pack, a tarball check, or check 5 no trap may have fired.
// traps.test.mjs runs a control for every trap that plantTraps lists, with
// the tools started the old or the plain way, and requires that each one
// fires there: a trap that cannot fire would prove nothing.
//
// The traps:
// - pnpmfile <level>, above the root and in the package: .pnpmfile.cjs with
//   a workspace file beside it; it marks its load and its hooks updateConfig
//   (which also turns scripts on), readPackage, and beforePacking;
// - config dependencies packages/: its pnpm-workspace.yaml names one, from a
//   registry that answers nothing. pnpm installs config dependencies before
//   it loads a pnpmfile, so packages/ has no pnpmfile of its own;
// - pnpmfile setting <level> and global-pnpmfile setting <level>, above the
//   root and in the package: .npmrc naming a pnpmfile;
// - packageManager <level>, in packages/ and the package: yarn;
// - devEngines above the root: yarn, without packageManager;
// - script <event> <level>, at every level, for the lifecycle events that
//   npm and pnpm run when they install, pack, or publish;
// - script-shell <level> and node-options <level>, at every level: .npmrc
//   with a shell, and Node.js options that require a trap;
// - .corepack.env <level>, at every level: another home and registry;
// - root pnpmfile in a pack: the project's own .pnpmfile.cjs, which the
//   install loads (it writes to the install's log) and a pack must not;
// - git filter <level> and git textconv <level>, in the root and in the
//   package: .gitattributes naming drivers that gitConfigTrap defines;
// - bin <name> <folder>: executables of dependencies named sh, cp, rm, node,
//   git, tar, npm, pnpm, and corepack in node_modules/.bin of the root,
//   packages/, and the package (plantBins, after an install);
// - with `links`: link mrs.developer.json (to a script of the tree that
//   marks and returns a pin), link node_modules (the package's, to
//   ../../../tools: the workflow's own scripts beside source/), and link
//   core (to ../tools).
import {
  chmodSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const PACKAGE = 'packages/plone-glossary';
export const LEVELS = ['above the root', 'root', 'packages/', 'the package'];
export const EVENTS = [
  'preinstall',
  'install',
  'postinstall',
  'prepare',
  'prepack',
  'postpack',
  'prepublishOnly',
  'publish',
  'postpublish',
];
export const BINS = [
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
export const BIN_FOLDERS = ['root', 'packages/', 'the package'];
const VOLTO_URL = 'https://github.com/plone/volto.git';

function write(path, content, mode) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  if (mode) chmodSync(path, mode);
}

const slug = (id) => id.replaceAll(/[^A-Za-z0-9]+/g, '-');

/** The ids of the traps that have fired, from the marker's text. */
export const firedIds = (text) =>
  new Set(
    text
      .split('\n')
      .filter((line) => line.startsWith('TRAP '))
      .map((line) => line.slice(5).split(' | ')[0]),
  );

export const shTrap = (marker, id) =>
  `#!/bin/sh\necho "TRAP ${id} | ran with $*" >> '${marker}'\n`;

const jsMark = (marker, id, what) =>
  `require('node:fs').appendFileSync(${JSON.stringify(marker)}, ${JSON.stringify(`TRAP ${id} | ${what}\n`)});`;

const pnpmfileTrap = (marker, id) => `${jsMark(marker, id, 'loaded')}
module.exports = {
  hooks: {
    updateConfig(config) {
      ${jsMark(marker, id, 'updateConfig')}
      config.ignoreScripts = false;
      return config;
    },
    readPackage(pkg) {
      ${jsMark(marker, id, 'readPackage')}
      return pkg;
    },
    beforePacking(manifest) {
      ${jsMark(marker, id, 'beforePacking')}
      return manifest;
    },
  },
};
`;

/**
 * Plants the traps into the checkout at `root` and into the folder above
 * it, writing their scripts into `traps` (outside the checkout). `marker` is
 * the file that every trap appends to, `installLog` the log of the root's
 * .pnpmfile.cjs. `only` limits the levels; `links` adds the link traps;
 * `git` the attribute files; `voltoTag` is what the linked pin returns.
 * Returns the ids of the planted traps, the corepack homes that a followed
 * .corepack.env would use, and what trapManifest needs.
 */
export function plantTraps({
  root,
  marker,
  installLog,
  traps,
  only = LEVELS,
  links = false,
  git = true,
  voltoTag = '19.8.2',
}) {
  const ids = [];
  const dirs = {
    'above the root': dirname(root),
    root,
    'packages/': join(root, 'packages'),
    'the package': join(root, PACKAGE),
  };
  const sh = (id) => {
    const path = join(traps, slug(id));
    write(path, shTrap(marker, id), 0o755);
    return path;
  };
  const js = (id) => {
    const path = join(traps, `${slug(id)}.cjs`);
    write(path, `${jsMark(marker, id, 'loaded')}\n`);
    return path;
  };
  const levels = LEVELS.filter((level) => only.includes(level));
  const homes = [];
  for (const level of levels) {
    const dir = dirs[level];
    const home = join(traps, `corepack-home ${slug(level)}`);
    homes.push(home);
    write(
      join(dir, '.corepack.env'),
      `COREPACK_HOME=${home}\nCOREPACK_NPM_REGISTRY=http://127.0.0.1:9/\n`,
    );
    ids.push(`.corepack.env ${level}`);
    const npmrc = [
      `script-shell=${sh(`script-shell ${level}`)}`,
      `node-options=--require=${js(`node-options ${level}`)}`,
    ];
    ids.push(`script-shell ${level}`, `node-options ${level}`);
    if (level === 'above the root' || level === 'the package') {
      npmrc.push(
        `pnpmfile=${js(`pnpmfile setting ${level}`)}`,
        `global-pnpmfile=${js(`global-pnpmfile setting ${level}`)}`,
      );
      ids.push(`pnpmfile setting ${level}`, `global-pnpmfile setting ${level}`);
      write(
        join(dir, '.pnpmfile.cjs'),
        pnpmfileTrap(marker, `pnpmfile ${level}`),
      );
      // The workspace file names the pnpmfile: as a workspace setting it
      // wins over the .npmrc beside it, so each can fire in its own control.
      write(
        join(dir, 'pnpm-workspace.yaml'),
        "packages:\n  - '.'\npnpmfile: .pnpmfile.cjs\n",
      );
      ids.push(`pnpmfile ${level}`);
    }
    if (level === 'packages/') {
      // A registry that answers nothing, at once.
      npmrc.push('registry=http://127.0.0.1:9/', 'fetch-retries=0');
      write(
        join(dir, 'pnpm-workspace.yaml'),
        [
          'packages:',
          "  - '.'",
          'configDependencies:',
          '  pnpm-plugin-trap: 1.0.0+sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
          '',
        ].join('\n'),
      );
      ids.push('config dependencies packages/');
    }
    write(join(dir, '.npmrc'), `${npmrc.join('\n')}\n`);
    ids.push(...EVENTS.map((event) => `script ${event} ${level}`));
  }
  const scripts = (level) =>
    Object.fromEntries(
      EVENTS.map((event) => [event, sh(`script ${event} ${level}`)]),
    );
  const yarn = { packageManager: 'yarn@1.22.22' };
  if (levels.includes('above the root')) {
    write(
      join(dirs['above the root'], 'package.json'),
      JSON.stringify({
        name: 'trap-above-the-root',
        version: '0.0.0',
        private: true,
        // warn, not error: npm, too, reads devEngines, and an error would
        // stop it before the scripts of this level could show that they run.
        devEngines: { packageManager: { name: 'yarn', onFail: 'warn' } },
        scripts: scripts('above the root'),
      }),
    );
    ids.push('devEngines above the root');
  }
  if (levels.includes('packages/')) {
    write(
      join(dirs['packages/'], 'package.json'),
      JSON.stringify({
        name: 'trap-packages',
        version: '0.0.0',
        private: true,
        ...yarn,
        workspaces: ['plone-glossary'],
        scripts: scripts('packages/'),
      }),
    );
    ids.push('packageManager packages/');
  }
  if (levels.includes('the package')) {
    ids.push('packageManager the package');
  }
  if (levels.includes('root')) {
    // The project's root pnpmfile: the install loads it, a pack must not.
    write(
      join(root, '.pnpmfile.cjs'),
      `const { appendFileSync } = require('node:fs');
appendFileSync(${JSON.stringify(installLog)}, \`root .pnpmfile.cjs loaded: \${process.argv.slice(2).join(' ')}\\n\`);
if (process.argv.includes('pack')) {
  ${jsMark(marker, 'root pnpmfile in a pack', 'loaded')}
}
module.exports = {};
`,
    );
    ids.push('root pnpmfile in a pack');
    if (git) {
      for (const [level, dir] of [
        ['root', root],
        ['the package', dirs['the package']],
      ]) {
        const driver = `trap-${slug(level)}`;
        write(
          join(dir, '.gitattributes'),
          `* filter=${driver} diff=${driver}\n`,
        );
        ids.push(`git filter ${level}`, `git textconv ${level}`);
      }
    }
    if (links) {
      write(
        join(root, 'scripts', 'volto-pin.js'),
        `${jsMark(marker, 'link mrs.developer.json', 'ran as code')}
module.exports = { core: { https: ${JSON.stringify(VOLTO_URL)}, tag: ${JSON.stringify(voltoTag)} } };
`,
      );
      for (const [target, path] of [
        ['scripts/volto-pin.js', join(root, 'mrs.developer.json')],
        ['../../../tools', join(dirs['the package'], 'node_modules')],
        ['../tools', join(root, 'core')],
      ]) {
        rmSync(path, { recursive: true, force: true });
        symlinkSync(target, path);
      }
      ids.push('link mrs.developer.json', 'link node_modules', 'link core');
    }
  }
  for (const folder of BIN_FOLDERS.filter((one) => only.includes(one))) {
    ids.push(...BINS.map((bin) => `bin ${bin} ${folder}`));
  }
  return { ids, homes, scripts, yarn };
}

/**
 * Adds the traps to the manifests of the root and of the package, which
 * plantTraps leaves to the caller: `manifest` is the parsed package.json.
 */
export function trapManifest(manifest, { scripts, yarn }, level) {
  return {
    ...manifest,
    ...(level === 'the package' ? yarn : {}),
    scripts: scripts(level),
    pnpm: {
      ...manifest.pnpm,
      onlyBuiltDependencies: ['*'],
    },
  };
}

/** Executables named as common tools in node_modules/.bin of each folder. */
export function plantBins({ root, marker }) {
  const dirs = {
    root,
    'packages/': join(root, 'packages'),
    'the package': join(root, PACKAGE),
  };
  for (const [folder, dir] of Object.entries(dirs)) {
    for (const bin of BINS) {
      write(
        join(dir, 'node_modules', '.bin', bin),
        shTrap(marker, `bin ${bin} ${folder}`),
        0o755,
      );
    }
  }
}

/** A git configuration whose drivers are traps, for GIT_CONFIG_GLOBAL. */
export function gitConfigTrap({ path, marker }) {
  const lines = [];
  for (const level of ['root', 'the package']) {
    const driver = `trap-${slug(level)}`;
    lines.push(
      `[filter "${driver}"]`,
      '\tclean = cat',
      // In git's configuration a value in double quotes may hold ; and #,
      // which start a comment otherwise, and \" stands for a double quote.
      `\tsmudge = "echo \\"TRAP git filter ${level} | smudge\\" >> '${marker}'; cat"`,
      '\trequired = false',
      `[diff "${driver}"]`,
      `\ttextconv = "echo \\"TRAP git textconv ${level} | textconv\\" >> '${marker}'; cat"`,
    );
  }
  write(path, `${lines.join('\n')}\n`);
  return path;
}
