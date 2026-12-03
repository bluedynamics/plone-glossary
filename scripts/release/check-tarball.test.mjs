import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  NPM_PACK_LIST,
  compareFiles,
  copyErrors,
  expectedFiles,
  manifestErrors,
  missingRequiredFiles,
  readPublished,
  tarballName,
} from './check-tarball.mjs';
import { tarball } from './fixtures.mjs';
import { plantBins, plantTraps, trapManifest } from './traps.mjs';

const name = '@bluedynamics/plone-glossary';
const version = '1.0.0-alpha.2';
const voltoVersion = '19.8.2';
const expected = { version, voltoVersion };
const manifest = (fields = {}) =>
  JSON.stringify({
    name,
    version,
    publishConfig: { access: 'public' },
    devDependencies: { '@plone/volto': '19.8.2' },
    peerDependencies: { '@plone/volto': '>=19.5.1 <20' },
    ...fields,
  });

describe('tarballName', () => {
  it('names the tarball of a scoped package as pnpm does', () => {
    assert.equal(
      tarballName(name, version),
      'bluedynamics-plone-glossary-1.0.0-alpha.2.tgz',
    );
  });
});

describe('manifestErrors', () => {
  it('passes the manifest of the package and version', () => {
    assert.deepEqual(manifestErrors(manifest(), expected), []);
  });

  it('reports another name or version', () => {
    const errors = manifestErrors(
      manifest({ name: '@bluedynamics/other', version: '1.0.0' }),
      expected,
    );
    assert.equal(errors.length, 2);
    assert.match(errors[0], /@bluedynamics\/other/);
    assert.match(errors[1], /1\.0\.0/);
  });

  it('reports a workspace: specifier that pnpm did not replace', () => {
    const errors = manifestErrors(
      manifest({ devDependencies: { '@plone/volto': 'workspace:*' } }),
      expected,
    );
    assert.match(errors.join('\n'), /devDependencies @plone\/volto/);
  });

  it('reports workspace: anywhere else in the manifest', () => {
    const errors = manifestErrors(
      manifest({ description: 'workspace:*' }),
      expected,
    );
    assert.match(errors.join('\n'), /workspace:/);
  });

  it('reports a manifest that is not JSON', () => {
    assert.match(manifestErrors('{', expected)[0], /not JSON/);
  });

  it('reports a top-level tag, which npm would stage under', () => {
    const errors = manifestErrors(manifest({ tag: 'latest' }), expected);
    assert.match(errors.join('\n'), /a field tag/);
  });

  it('reports a publishConfig other than public access', () => {
    for (const publishConfig of [
      undefined,
      { access: 'restricted' },
      { access: 'public', tag: 'latest' },
      { access: 'public', registry: 'https://registry.example/' },
    ]) {
      const errors = manifestErrors(manifest({ publishConfig }), expected);
      assert.match(
        errors.join('\n'),
        /publishConfig/,
        JSON.stringify(publishConfig),
      );
    }
  });

  it('reports a Volto version other than the one the repository pins', () => {
    const errors = manifestErrors(
      manifest({ devDependencies: { '@plone/volto': '19.9.9' } }),
      expected,
    );
    assert.match(errors.join('\n'), /@plone\/volto 19\.9\.9.*19\.8\.2/);
  });
});

describe('missingRequiredFiles', () => {
  it('passes a tarball with the manifest, the README, and the license', () => {
    const files = ['package.json', 'README.md', 'LICENSE', 'src/index.ts'];
    assert.deepEqual(missingRequiredFiles(files), []);
  });

  it('names what is missing', () => {
    assert.deepEqual(missingRequiredFiles(['package.json', 'src/index.ts']), [
      'README.md',
      'LICENSE',
    ]);
  });
});

describe('expectedFiles', () => {
  it("takes npm's list with scripts off, and README.md and LICENSE, which the pack copies in", () => {
    const calls = [];
    const runner = (command, args, options) => {
      calls.push({ command, args, ...options });
      return JSON.stringify([
        { files: [{ path: 'package.json' }, { path: 'src/index.ts' }] },
      ]);
    };
    assert.deepEqual(expectedFiles('packages/x', runner), [
      'package.json',
      'src/index.ts',
      'README.md',
      'LICENSE',
    ]);
    assert.deepEqual(calls, [
      {
        command: 'npm',
        args: ['pack', '--dry-run', '--json', '--ignore-scripts'],
        cwd: 'packages/x',
      },
    ]);
    assert.deepEqual(NPM_PACK_LIST, calls[0].args);
  });

  it('names README.md and LICENSE once when npm lists them too', () => {
    const runner = () =>
      JSON.stringify([
        { files: [{ path: 'LICENSE' }, { path: 'package.json' }] },
      ]);
    assert.deepEqual(expectedFiles('p', runner), [
      'LICENSE',
      'package.json',
      'README.md',
    ]);
  });

  // npm itself, in a package whose prepack and postpack are the real ones,
  // with a dependency's executables named cp and sh in node_modules/.bin.
  describe('with npm', () => {
    let root;
    before(() => {
      root = mkdtempSync(join(tmpdir(), 'check-tarball-test-'));
    });
    after(() => {
      rmSync(root, { recursive: true, force: true });
    });
    let packages = 0;
    function hostilePackage() {
      packages += 1;
      const dir = join(root, `package-${packages}`);
      const marker = join(root, `marker-${packages}`);
      mkdirSync(join(dir, 'src'), { recursive: true });
      mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({
          name: '@bluedynamics/plone-glossary',
          version: '1.0.0',
          files: ['src'],
          scripts: {
            prepack: 'cp ../../README.md ../../LICENSE ./',
            postpack: 'rm -f README.md LICENSE',
          },
        }),
      );
      writeFileSync(join(dir, 'src', 'index.js'), 'export default 1;\n');
      for (const name of ['cp', 'sh']) {
        const bin = join(dir, 'node_modules', '.bin', name);
        writeFileSync(
          bin,
          `#!/bin/sh\necho "${name} of a dependency ran with $*" >> '${marker}'\n`,
        );
        chmodSync(bin, 0o755);
      }
      return { dir, marker };
    }
    // Its notices go to the test's output, not to the terminal.
    const quiet = (command, args, options) =>
      execFileSync(command, args, {
        ...options,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });

    it('runs no script and no executable of a dependency', () => {
      const { dir, marker } = hostilePackage();
      assert.deepEqual(expectedFiles(dir, quiet).sort(), [
        'LICENSE',
        'README.md',
        'package.json',
        'src/index.js',
      ]);
      assert.equal(
        existsSync(marker),
        false,
        existsSync(marker) ? readFileSync(marker, 'utf8') : '',
      );
    });

    it("runs the dependency's executables when npm runs the scripts, which is why the check turns them off", () => {
      const { dir, marker } = hostilePackage();
      quiet('npm', ['pack', '--dry-run', '--json'], { cwd: dir });
      assert.match(
        readFileSync(marker, 'utf8'),
        /^sh of a dependency ran with -c cp \.\.\/\.\.\/README\.md \.\.\/\.\.\/LICENSE \.\/$/m,
      );
    });
  });
});

describe('copyErrors', () => {
  const root = {
    'README.md': Buffer.from('The readme.\n'),
    LICENSE: Buffer.from('The license.\n'),
  };
  const read = (name) => root[name];
  const contents = (readme, license) =>
    new Map([
      ['package/README.md', { mode: 0o644, data: Buffer.from(readme) }],
      ['package/LICENSE', { mode: 0o644, data: Buffer.from(license) }],
    ]);

  it("passes copies with the bytes of the root's files", () => {
    assert.deepEqual(
      copyErrors(contents('The readme.\n', 'The license.\n'), read),
      [],
    );
  });

  it('names each copy that differs', () => {
    assert.deepEqual(copyErrors(contents('Other.\n', 'Other.\n'), read), [
      "The tarball's README.md is not the README.md of the root.",
      "The tarball's LICENSE is not the LICENSE of the root.",
    ]);
  });

  it('names a copy of the same length with other bytes', () => {
    assert.deepEqual(
      copyErrors(contents('The README.\n', 'The License.\n'), read),
      [
        "The tarball's README.md is not the README.md of the root.",
        "The tarball's LICENSE is not the LICENSE of the root.",
      ],
    );
  });

  it('leaves a missing copy to the check of required files', () => {
    assert.deepEqual(copyErrors(new Map(), read), []);
  });
});

describe('compareFiles', () => {
  it('passes the same files in any order', () => {
    assert.deepEqual(compareFiles(['b', 'a'], ['a', 'b']), {
      missing: [],
      extra: [],
    });
  });

  it('names missing and extra files', () => {
    assert.deepEqual(compareFiles(['a', 'b', 'c'], ['a', 'd', 'b', 'e']), {
      missing: ['c'],
      extra: ['d', 'e'],
    });
  });
});

describe('readPublished', () => {
  const bytes = tarball([['package/package.json', '{}']]);
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  const answer = (status, body) => async () => ({
    status,
    ok: status === 200,
    arrayBuffer: async () => body,
  });
  const url = 'https://registry.example/plone-glossary-1.0.0.tgz';

  it('reads the published tarball when its integrity matches', async () => {
    const files = await readPublished(url, integrity, answer(200, bytes));
    assert.deepEqual([...files.keys()], ['package/package.json']);
  });

  it('refuses a tarball whose integrity does not match', async () => {
    await assert.rejects(
      readPublished(url, 'sha512-other', answer(200, bytes)),
      /does not have the integrity/,
    );
  });

  it('fails when the registry does not answer with the tarball', async () => {
    await assert.rejects(
      readPublished(url, integrity, answer(404, Buffer.alloc(0))),
      /answered 404/,
    );
  });
});

// The whole check, as the release workflow runs it in the root of the
// checkout, with npm itself for the list of files.
describe('check-tarball.mjs on the command line', () => {
  const script = fileURLToPath(new URL('./check-tarball.mjs', import.meta.url));
  let root;
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'check-tarball-cli-'));
  });
  after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  let checkouts = 0;
  function check(readme, { hostile = false } = {}) {
    checkouts += 1;
    const dir = hostile
      ? join(root, `hostile-${checkouts}`, 'checkout')
      : join(root, `checkout-${checkouts}`);
    const packageDir = join(dir, 'packages', 'plone-glossary');
    mkdirSync(join(packageDir, 'src'), { recursive: true });
    writeFileSync(
      join(dir, 'mrs.developer.json'),
      JSON.stringify({ core: { tag: voltoVersion } }),
    );
    writeFileSync(join(dir, 'README.md'), 'The readme.\n');
    writeFileSync(join(dir, 'LICENSE'), 'The license.\n');
    let packageJson = manifest({ files: ['src'] });
    let tree;
    if (hostile) {
      const traps = join(root, `traps-${checkouts}`);
      tree = {
        marker: join(traps, 'marker'),
        installLog: join(traps, 'install.log'),
        traps,
        packageDir,
      };
      const planted = plantTraps({ root: dir, ...tree });
      packageJson = JSON.stringify(
        trapManifest(JSON.parse(packageJson), planted, 'the package'),
      );
      plantBins({ root: dir, ...tree });
    }
    writeFileSync(join(packageDir, 'package.json'), packageJson);
    writeFileSync(join(packageDir, 'src', 'index.js'), 'export default 1;\n');
    const folder = join(dir, 'tarball');
    mkdirSync(folder);
    writeFileSync(
      join(folder, tarballName(name, version)),
      tarball([
        ['package/package.json', packageJson],
        ['package/README.md', readme],
        ['package/LICENSE', 'The license.\n'],
        ['package/src/index.js', 'export default 1;\n'],
      ]),
    );
    const answer = spawnSync(process.execPath, [script, folder, version], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        // As some shells have it: the dependencies' executables of the
        // folder that a command runs in come first.
        PATH: `./node_modules/.bin:${process.env.PATH}`,
        GITHUB_ACTIONS: '',
        GITHUB_OUTPUT: '',
        PUBLISHED_TARBALL: '',
      },
    });
    return hostile ? { answer, tree } : answer;
  }
  const fired = (marker) =>
    existsSync(marker) ? readFileSync(marker, 'utf8') : '';

  it('runs no trap of a hostile tree, and passes its tarball', () => {
    const { answer, tree } = check('The readme.\n', { hostile: true });
    assert.equal(answer.status, 0, answer.stdout + answer.stderr);
    assert.match(answer.stdout, /Files: 4, as npm would pack \(4\)\./);
    assert.equal(fired(tree.marker), '');
    assert.equal(fired(tree.installLog), '');
  });

  it("the traps are live: a plain npm pack --dry-run in the package runs packages/'s script shell", () => {
    const { tree } = check('The readme.\n', { hostile: true });
    spawnSync('npm', ['pack', '--dry-run', '--json'], {
      cwd: tree.packageDir,
      encoding: 'utf8',
    });
    assert.match(
      fired(tree.marker),
      /^script-shell of packages\/ ran with -c \S+prepack-script-of-the-package$/m,
    );
  });

  it('passes a tarball as pack.mjs writes it', () => {
    const answer = check('The readme.\n');
    assert.equal(answer.status, 0, answer.stdout + answer.stderr);
    assert.match(answer.stdout, /Files: 4, as npm would pack \(4\)\./);
  });

  it("fails a tarball whose README.md is not the root's", () => {
    const answer = check('Another readme.\n');
    assert.equal(answer.status, 1);
    assert.match(
      answer.stdout,
      /The tarball's README\.md is not the README\.md of the root\./,
    );
  });
});
