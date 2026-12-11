// Checks the packages the way a Volto project installs them: from tarballs,
// with the core only as the adapter's dependency. The development app lists
// the core itself, so it does not exercise that path.
//
// Run it in `volto/`: `node ../scripts/consumer-check.mjs --shape direct|policy [--keep]`,
// or `make consumer-check SHAPE=policy`. It sets up a Volto project in a new
// folder under the system's temporary folder, outside the repository, so that
// no `node_modules` of the repository lies above it.
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  copyFileSync,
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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTER = '@bluedynamics/plone-glossary';
const CORE = '@bluedynamics/plone-glossary-core';

/**
 * A string that `packages/plone-glossary-core/react/activation.ts` defines
 * once, in `OPT_OUT_SELECTOR`, and that no other source file of the core
 * repeats. A minifier keeps the content of a string, and the selector is
 * used once, so the server bundle holds it once when the core is bundled
 * once, and twice when two copies of the core are bundled.
 */
export const CORE_MARKER = '[data-glossary=';

/** The number of times `marker` occurs in `text`, without overlaps. */
export function countOccurrences(text, marker) {
  if (marker === '') return 0;
  let count = 0;
  for (
    let at = text.indexOf(marker);
    at !== -1;
    at = text.indexOf(marker, at + marker.length)
  ) {
    count += 1;
  }
  return count;
}

/** The `package.json` of the consumer project. */
export function consumerManifest({
  shape,
  adapterTarball,
  coreTarball,
  packageManager,
  pnpm = {},
}) {
  const dependencies = {
    '@plone/volto': 'workspace:*',
    '@plone/registry': 'workspace:*',
  };
  if (shape === 'policy') {
    dependencies['consumer-policy'] = 'workspace:*';
  } else {
    dependencies[ADAPTER] = `file:${adapterTarball}`;
  }
  return {
    name: 'consumer-project',
    private: true,
    dependencies,
    pnpm: {
      ...pnpm,
      overrides: { ...pnpm.overrides, [CORE]: `file:${coreTarball}` },
    },
    packageManager,
  };
}

function parseArguments(argv) {
  const options = { shape: '', keep: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--keep') options.keep = true;
    else if (argv[i] === '--shape') options.shape = argv[(i += 1)] ?? '';
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  if (options.shape !== 'direct' && options.shape !== 'policy') {
    throw new Error('Give --shape direct or --shape policy.');
  }
  return options;
}

function main() {
  const { shape, keep } = parseArguments(process.argv.slice(2));
  const started = Date.now();
  const project = mkdtempSync(join(tmpdir(), 'plone-glossary-consumer-'));
  const logPath = join(project, 'consumer-check.log');
  const log = openSync(logPath, 'a');
  const failures = [];
  const run = (title, command, args, env = {}) => {
    console.log(`==> ${title}`);
    const result = spawnSync(command, args, {
      cwd: project,
      env: { ...process.env, ...env },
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
      ['adapter', 'plone-glossary'],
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

    const app = JSON.parse(
      readFileSync(join(ROOT, 'volto/package.json'), 'utf8'),
    );
    const pnpm = structuredClone(app.pnpm);
    // The check builds, it does not run Cypress: skip its binary download.
    pnpm.onlyBuiltDependencies = pnpm.onlyBuiltDependencies.filter(
      (name) => name !== 'cypress',
    );
    const manifest = consumerManifest({
      shape,
      adapterTarball: packed.adapter,
      coreTarball: packed.core,
      packageManager: app.packageManager,
      pnpm,
    });
    for (const name of ['mrs.developer.json', '.npmrc', '.pnpmfile.cjs']) {
      copyFileSync(join(ROOT, 'volto', name), join(project, name));
    }
    writeFileSync(
      join(project, 'package.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    const workspaces = ['core/packages/*'];
    if (shape === 'policy') {
      workspaces.push('consumer-policy');
      mkdirSync(join(project, 'consumer-policy'));
      writeFileSync(
        join(project, 'consumer-policy/package.json'),
        `${JSON.stringify(
          {
            name: 'consumer-policy',
            version: '1.0.0',
            private: true,
            main: 'index.js',
            addons: [ADAPTER],
            dependencies: { [ADAPTER]: `file:${packed.adapter}` },
          },
          null,
          2,
        )}\n`,
      );
      writeFileSync(
        join(project, 'consumer-policy/index.js'),
        'export default function applyConfig(config) {\n  return config;\n}\n',
      );
    }
    writeFileSync(
      join(project, 'pnpm-workspace.yaml'),
      `packages:\n${workspaces.map((w) => `  - '${w}'`).join('\n')}\n`,
    );
    const addons =
      shape === 'policy'
        ? ['consumer-policy']
        : [`${ADAPTER}:titleBlock,descriptionBlock`];
    writeFileSync(
      join(project, 'volto.config.js'),
      `module.exports = { addons: ${JSON.stringify(addons)}, theme: '' };\n`,
    );

    run('Fetch Volto', 'pnpm', [
      'dlx',
      'mrs-developer',
      'missdev',
      '--no-config',
      '--fetch-https',
    ]);
    run('Install', 'pnpm', ['i']);
    run('Build the dependencies of Volto', 'pnpm', [
      '--filter',
      '@plone/registry',
      '--filter',
      '@plone/components',
      'build',
    ]);
    // Volto's registry finds the core through the NODE_PATH that pnpm's
    // shims set, so the build runs through pnpm.
    run('Build Volto', 'pnpm', ['--filter', '@plone/volto', 'build'], {
      VOLTOCONFIG: join(project, 'volto.config.js'),
    });

    const build = join(project, 'core/packages/volto/build');
    // In the policy shape the project has no @bluedynamics folder at all.
    const scope = join(project, 'node_modules/@bluedynamics');
    const installed = existsSync(scope) ? readdirSync(scope) : [];
    if (installed.includes('plone-glossary-core')) {
      failures.push(
        `The project's node_modules/@bluedynamics holds plone-glossary-core: ${installed.join(', ')}`,
      );
    }
    const server = countOccurrences(
      readFileSync(join(build, 'server.js'), 'utf8'),
      CORE_MARKER,
    );
    if (server !== 1) {
      failures.push(
        `The server bundle holds the core marker ${server} times, not once`,
      );
    }
    const scripts = join(build, 'public/static/js');
    const client = readdirSync(scripts)
      .filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(scripts, name), 'utf8'))
      .join('\n');
    for (const needle of ['glossary-term__trigger', 'glossary-retry']) {
      if (countOccurrences(client, needle) < 1) {
        failures.push(`The client bundles do not hold ${needle}`);
      }
    }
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
  console.log(`OK: shape ${shape}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
