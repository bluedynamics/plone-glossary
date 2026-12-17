// Checks the packages the way a Plone Aurora project installs them: from
// tarballs, with the core only as a pnpm override. The development app in
// `aurora/` lists the workspace's packages, so it does not exercise that path.
//
// Run it in `aurora/`: `node ../scripts/aurora-consumer-check.mjs [--keep]`, or
// `make consumer-check`. It sets up a project in a new folder under the
// system's temporary folder, outside the repository, installs it without a
// lockfile, builds it, and asserts what the build and the lockfile hold. It
// runs by hand, takes minutes, and needs the network.
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CORE_MARKER, countOccurrences } from './consumer-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = '@bluedynamics/plone-glossary-aurora';
const POLICY = '@bluedynamics/plone-glossary-aurora-app-policy';
const CORE = '@bluedynamics/plone-glossary-core';

/** The routes that the adapter registers. */
export const ROUTES = ['@glossary-tooltip-terms', '@glossary-terms'];

/**
 * The packages of which a project ships exactly one copy: react-aria keeps
 * its portal context in the package, react-i18next finds Aurora's provider
 * only through one copy, and the registry and the router keep their state in
 * the module.
 */
export const ONE_COPY = [
  'react-aria',
  'react-i18next',
  '@plone/registry',
  '@plone/react-router',
];

/**
 * The copies of `name` in a pnpm lockfile, sorted: the keys of its entries in
 * the `snapshots:` section, each the version with the peers it was resolved
 * with, such as `@plone/registry@4.0.0-alpha.12(vite@7.3.8)`. pnpm installs
 * one folder per snapshot, so one version that resolves its peers in two ways
 * is two copies; the `packages:` section lists that version once. In a
 * lockfile of version 9, `snapshots:` is the last section.
 */
export function copiesOf(lockfile, name) {
  const start = lockfile.indexOf('\nsnapshots:\n');
  if (start === -1) return [];
  const copies = [];
  for (const line of lockfile.slice(start).split('\n')) {
    // A key reads `name@version(peers)`, quoted when it starts with `@`,
    // and ends with `:`, or with `: {}` for a snapshot without dependencies.
    const match = /^ {2}'?([^\s'][^']*?)'?:( \{\})?$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (key.slice(0, key.indexOf('@', 1)) === name) copies.push(key);
  }
  return copies.sort();
}

/** One message for each package that the lockfile does not hold exactly once. */
export function oneCopyFailures(lockfile, names = ONE_COPY) {
  const failures = [];
  for (const name of names) {
    const copies = copiesOf(lockfile, name);
    if (copies.length === 0) {
      failures.push(`The lockfile does not hold ${name}`);
    } else if (copies.length > 1) {
      failures.push(
        `The lockfile holds ${copies.length} copies of ${name}, not one: ${copies.join(', ')}`,
      );
    }
  }
  return failures;
}

/** The files with the extension `.js` below `folder`. */
function scriptsBelow(folder) {
  return readdirSync(folder, { recursive: true })
    .filter((name) => name.endsWith('.js'))
    .map((name) => join(folder, name));
}

/** The number of times `marker` occurs in the `.js` files below `folder`. */
export function countMarkerInFolder(folder, marker) {
  return scriptsBelow(folder)
    .map((file) => countOccurrences(readFileSync(file, 'utf8'), marker))
    .reduce((sum, count) => sum + count, 0);
}

/** The routes of `names` that the tree of the registry's routes lacks. */
export function missingRoutes(tree, names = ROUTES) {
  const paths = new Set();
  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.path !== undefined) paths.add(node.path);
      if (Array.isArray(node.children)) walk(node.children);
    }
  };
  walk(tree);
  return names.filter((name) => !paths.has(name));
}

/** The add-ons of `names` that the registry's add-on list lacks. */
export function missingAddons(addonsInfo, names) {
  const listed = new Set(addonsInfo.map((addon) => addon.name));
  return names.filter((name) => !listed.has(name));
}

/**
 * The `package.json` of the project: the app's own, without the workspace's
 * packages and the tools of the repository's tests, with the adapter as a
 * tarball, the policy by link, and the core only as an override.
 */
export function auroraManifest({ app, adapterTarball, coreTarball }) {
  const dependencies = { ...app.dependencies };
  dependencies[ADAPTER] = `file:${adapterTarball}`;
  dependencies[POLICY] = 'link:./policy';
  const devDependencies = Object.fromEntries(
    Object.entries(app.devDependencies).filter(
      ([name]) => !/cypress/.test(name),
    ),
  );
  return {
    name: 'consumer-project',
    private: true,
    type: app.type,
    scripts: { build: app.scripts.build },
    dependencies,
    devDependencies,
    pnpm: {
      ...app.pnpm,
      overrides: { ...app.pnpm.overrides, [CORE]: `file:${coreTarball}` },
    },
    packageManager: app.packageManager,
  };
}

function parseArguments(argv) {
  const options = { keep: false };
  for (const argument of argv) {
    if (argument === '--keep') options.keep = true;
    else throw new Error(`Unknown argument ${argument}`);
  }
  return options;
}

function main() {
  const { keep } = parseArguments(process.argv.slice(2));
  const started = Date.now();
  const project = mkdtempSync(
    join(tmpdir(), 'plone-glossary-aurora-consumer-'),
  );
  const logPath = join(project, 'consumer-check.log');
  const log = openSync(logPath, 'a');
  const failures = [];
  const run = (title, command, args) => {
    console.log(`==> ${title}`);
    const result = spawnSync(command, args, {
      cwd: project,
      env: process.env,
      stdio: ['ignore', log, log],
    });
    if (result.status !== 0) {
      throw new Error(
        `${title} failed (${result.status ?? result.signal}), log: ${logPath}\n` +
          readFileSync(logPath, 'utf8').split('\n').slice(-40).join('\n'),
      );
    }
  };

  console.log(`Project folder: ${project}`);
  try {
    const packed = {};
    for (const [key, folder] of [
      ['adapter', 'plone-glossary-aurora'],
      ['core', 'plone-glossary-core'],
    ]) {
      const destination = join(project, 'tarballs', key);
      mkdirSync(destination, { recursive: true });
      run(`Pack ${folder}`, 'pnpm', [
        '--dir',
        join(ROOT, 'packages', folder),
        'pack',
        '--pack-destination',
        destination,
      ]);
      const [name] = readdirSync(destination).filter((n) => n.endsWith('.tgz'));
      packed[key] = join(destination, name);
    }

    const source = join(ROOT, 'aurora');
    const app = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
    const manifest = auroraManifest({
      app,
      adapterTarball: packed.adapter,
      coreTarball: packed.core,
    });
    writeFileSync(
      join(project, 'package.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    for (const name of [
      'registry.config.ts',
      'vite.config.ts',
      'react-router.config.ts',
      'tsconfig.json',
      'app',
      'policy',
    ]) {
      cpSync(join(source, name), join(project, name), { recursive: true });
    }

    run('Install', 'pnpm', ['install']);
    run('Build', 'pnpm', ['build']);

    const plone = join(project, '.plone');
    const addons = missingAddons(
      JSON.parse(readFileSync(join(plone, 'registry.addonsInfo.json'), 'utf8')),
      [ADAPTER, CORE],
    );
    for (const name of addons) {
      failures.push(`The registry does not list the add-on ${name}`);
    }
    for (const route of missingRoutes(
      JSON.parse(readFileSync(join(plone, 'registry.routes.json'), 'utf8')),
    )) {
      failures.push(`The registry's routes do not hold ${route}`);
    }

    const server = countMarkerInFolder(
      join(project, 'build/server'),
      CORE_MARKER,
    );
    if (server !== 1) {
      failures.push(
        `The server build holds the core marker ${server} times, not once`,
      );
    }
    if (countMarkerInFolder(join(project, 'build/client'), CORE_MARKER) < 1) {
      failures.push('The client bundles do not hold the core marker');
    }

    const german = join(project, 'public/locales/de/common.json');
    if (
      !existsSync(german) ||
      !('plone-glossary' in JSON.parse(readFileSync(german, 'utf8')))
    ) {
      failures.push(
        "public/locales/de/common.json does not hold 'plone-glossary'",
      );
    }

    failures.push(
      ...oneCopyFailures(readFileSync(join(project, 'pnpm-lock.yaml'), 'utf8')),
    );
  } catch (error) {
    failures.push(error.message);
  } finally {
    closeSync(log);
    console.log(`Folder: ${project}${keep ? ' (kept)' : ' (removed)'}`);
    console.log(`Duration: ${Math.round((Date.now() - started) / 1000)} s`);
    if (!keep) rmSync(project, { recursive: true, force: true });
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`FAIL: ${failure}`);
    process.exit(1);
  }
  console.log('OK: Aurora project');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
