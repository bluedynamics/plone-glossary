// A test fixture for the invariant of the release: between the checkout of
// the released commit and the finished tarball, no code of that commit and
// no code of a dependency runs, and the tools take no instruction from the
// tree about what to execute. The tree decides content only.
//
// plantTraps fills a checkout with a trap at every level that a tool looks
// at for configuration or code: the folder above the root, the root,
// packages/, and the package's folder. Every trap appends a line to the
// marker file when it runs, so after a pack, a tarball check, or check 5 the
// marker must not exist. The tests also run the tools the old way, to show
// that the traps are live.
//
// The traps:
// - .pnpmfile.cjs above the root, in packages/, and in the package: on load,
//   and in the hooks updateConfig (which turns scripts back on), readPackage,
//   and beforePacking;
// - .pnpmfile.cjs in the root: the project's own, which the install loads; it
//   writes to the log of the install, and it is a trap in a pack;
// - pnpm-workspace.yaml above the root, in packages/ (with config
//   dependencies from an address that answers nothing), and in the package,
//   each naming its .pnpmfile.cjs;
// - package.json above the root, in packages/ (an npm workspace root for the
//   package), and the package's own: packageManager and devEngines naming
//   yarn, a script for every lifecycle event, and a pnpm field;
// - the root's package.json: a script for every lifecycle event and a pnpm
//   field, beside the pinned packageManager;
// - .npmrc at every level: scripts and pnpmfiles turned on again, a script
//   shell, Node.js options that require a trap, and a pnpmfile and a global
//   pnpmfile (not in the root, whose pnpmfile settings the gate covers);
// - .corepack.env at every level: another home, registry, and no strictness;
// - .gitattributes in the root and in the package: a filter, diff, and merge
//   driver that gitConfigTrap defines;
// - executables of dependencies named sh, cp, rm, node, git, tar, npm, pnpm,
//   and corepack in node_modules/.bin of the root, packages/, and the
//   package (plantBins, after an install).
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PACKAGE = 'packages/plone-glossary';
const LIFECYCLE = [
  'preinstall',
  'install',
  'postinstall',
  'prepare',
  'preprepare',
  'postprepare',
  'prepack',
  'postpack',
  'prepublish',
  'prepublishOnly',
  'publish',
  'postpublish',
  'pack',
  'dependencies',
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

function write(path, content, mode) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  if (mode) chmodSync(path, mode);
}

const shTrap = (marker, name) =>
  `#!/bin/sh\necho "${name} ran with $*" >> '${marker}'\n`;

const jsTrap = (marker, name) => {
  const append = (what) =>
    `require('node:fs').appendFileSync(${JSON.stringify(marker)}, ${JSON.stringify(`${what}\n`)});`;
  return `${append(`${name} loaded`)}
module.exports = {
  hooks: {
    updateConfig(config) {
      ${append(`${name} updateConfig`)}
      config.ignoreScripts = false;
      return config;
    },
    readPackage(pkg) {
      ${append(`${name} readPackage`)}
      return pkg;
    },
    beforePacking(manifest) {
      ${append(`${name} beforePacking`)}
      return manifest;
    },
  },
};
`;
};

/**
 * The files of the traps for the checkout at `root`, with the shell and
 * JavaScript traps that they name in `traps` (outside the checkout).
 * `marker` is the file that every trap appends to; `installLog` is the log
 * of the root's .pnpmfile.cjs in an install. Returns the paths that a tool
 * would create if it followed a trap: the corepack homes of .corepack.env.
 */
export function plantTraps({
  root,
  marker,
  installLog,
  traps,
  only = ['above the root', 'root', 'packages/', 'the package'],
}) {
  const parent = dirname(root);
  const sh = (name) => {
    const path = join(traps, name.replaceAll(/[^A-Za-z0-9]+/g, '-'));
    write(path, shTrap(marker, name), 0o755);
    return path;
  };
  const js = (name) => {
    const path = join(traps, `${name.replaceAll(/[^A-Za-z0-9]+/g, '-')}.cjs`);
    write(path, jsTrap(marker, name));
    return path;
  };
  const homes = [];
  const levels = {
    'above the root': parent,
    root,
    'packages/': join(root, 'packages'),
    'the package': join(root, PACKAGE),
  };
  for (const [level, dir] of Object.entries(levels)) {
    if (!only.includes(level)) continue;
    const home = join(traps, `corepack-home of ${level}`);
    homes.push(home);
    write(
      join(dir, '.corepack.env'),
      `COREPACK_HOME=${home}\nCOREPACK_NPM_REGISTRY=http://127.0.0.1:9/\nCOREPACK_ENABLE_STRICT=0\n`,
    );
    const npmrc = [
      'ignore-scripts=false',
      'ignore-pnpmfile=false',
      'enable-pre-post-scripts=true',
      `script-shell=${sh(`script-shell of ${level}`)}`,
      `node-options=--require=${js(`node-options of ${level}`)}`,
    ];
    if (level !== 'root') {
      npmrc.push(
        `pnpmfile=${js(`pnpmfile setting of ${level}`)}`,
        `global-pnpmfile=${js(`global-pnpmfile setting of ${level}`)}`,
        'registry=http://127.0.0.1:9/',
      );
    }
    write(join(dir, '.npmrc'), `${npmrc.join('\n')}\n`);
    if (level === 'root') continue;
    write(join(dir, '.pnpmfile.cjs'), jsTrap(marker, `pnpmfile of ${level}`));
    write(
      join(dir, 'pnpm-workspace.yaml'),
      [
        'packages:',
        "  - '.'",
        "  - '*'",
        'pnpmfile: .pnpmfile.cjs',
        ...(level === 'packages/'
          ? [
              'configDependencies:',
              '  pnpm-plugin-trap: 1.0.0+sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
            ]
          : []),
        '',
      ].join('\n'),
    );
  }
  const scripts = (level) =>
    Object.fromEntries(
      LIFECYCLE.map((event) => [event, sh(`${event} script of ${level}`)]),
    );
  const yarn = {
    packageManager: 'yarn@1.22.22',
    devEngines: { packageManager: { name: 'yarn', onFail: 'warn' } },
  };
  for (const level of ['above the root', 'packages/']) {
    if (!only.includes(level)) continue;
    write(
      join(levels[level], 'package.json'),
      JSON.stringify({
        name: `trap-${level.replaceAll(/[^a-z]+/g, '-')}`,
        version: '0.0.0',
        private: true,
        ...yarn,
        ...(level === 'packages/' ? { workspaces: ['plone-glossary'] } : {}),
        scripts: scripts(level),
        pnpm: { onlyBuiltDependencies: ['*'], executionEnv: {} },
      }),
    );
  }
  if (only.includes('root')) {
    // The project's root pnpmfile: the install loads it, a pack must not.
    write(
      join(root, '.pnpmfile.cjs'),
      `const { appendFileSync } = require('node:fs');
  const pack = process.argv.includes('pack');
  appendFileSync(${JSON.stringify(installLog)}, \`root .pnpmfile.cjs loaded: \${process.argv.slice(2).join(' ')}\\n\`);
  if (pack) appendFileSync(${JSON.stringify(marker)}, 'root .pnpmfile.cjs loaded in a pack\\n');
  module.exports = {};
  `,
    );
    for (const dir of [root, levels['the package']]) {
      write(
        join(dir, '.gitattributes'),
        '* filter=trap diff=trap merge=trap\n',
      );
    }
  }
  return { homes, scripts, yarn };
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
      executionEnv: {},
    },
  };
}

/** Executables named as common tools in node_modules/.bin of each level. */
export function plantBins({ root, marker, traps }) {
  for (const dir of [root, join(root, 'packages'), join(root, PACKAGE)]) {
    for (const bin of BINS) {
      const where = dir === root ? 'root' : dir.slice(root.length + 1);
      write(
        join(dir, 'node_modules', '.bin', bin),
        shTrap(marker, `${bin} of a dependency in ${where}`),
        0o755,
      );
    }
  }
  return traps;
}

/** A git configuration whose drivers are traps, for GIT_CONFIG_GLOBAL. */
export function gitConfigTrap({ path, marker }) {
  const driver = (name) => `echo "${name}" >> '${marker}'; cat`;
  write(
    path,
    [
      '[filter "trap"]',
      `\tclean = ${driver('git filter clean')}`,
      `\tsmudge = ${driver('git filter smudge')}`,
      '\trequired = false',
      '[diff "trap"]',
      `\ttextconv = ${driver('git textconv')}`,
      '[merge "trap"]',
      `\tdriver = ${driver('git merge driver')}`,
      '',
    ].join('\n'),
  );
  return path;
}
