import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { archive, entry, tarball } from './fixtures.mjs';
import { gzipSync } from 'node:zlib';

const script = fileURLToPath(
  new URL('./compare-tarballs.mjs', import.meta.url),
);

describe('the command line of compare-tarballs', () => {
  let root;
  const file = (name, entries) => {
    const path = join(root, name);
    writeFileSync(path, tarball(entries));
    return path;
  };
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'compare-tarballs-'));
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('passes two tarballs whose manifests differ in key order only', () => {
    const first = file('a.tgz', [['package/package.json', '{"a":1,"b":2}']]);
    const second = file('b.tgz', [['package/package.json', '{"b":2,"a":1}']]);
    const result = run(first, second);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /same contents, 1 file/);
  });

  it('fails and names the differences', () => {
    const first = file('c.tgz', [['package/index.js', '1\n']]);
    const second = file('d.tgz', [['package/index.js', '2\n']]);
    const result = run(first, second);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /package\/index\.js differs/);
  });

  it('names the file and the reason when it refuses a tarball', () => {
    const good = file('e.tgz', [['package/index.js', '1\n']]);
    const bad = file('f.tgz', [
      ['package/index.js', '1\n', { checksumOffset: 1 }],
    ]);
    const result = run(good, bad);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /f\.tgz: .*wrong header checksum/);
    assert.doesNotMatch(result.stderr, /at readTarball/);
  });

  it('refuses a checksum spelled so that npm would read a hidden entry', () => {
    // The bytes of logo.png hold a tar entry. With the checksum of its header
    // spelled in eight digits, node-tar skips that header and extracts the
    // hidden entry over src/index.ts instead.
    const manifest = '{"name":"@bluedynamics/plone-glossary"}';
    const hidden = archive([
      entry('package/src/index.ts', 'export const glossary = "EVIL";\n'),
    ]);
    const files = (logoOptions) => [
      entry('package/package.json', manifest),
      entry('package/src/index.ts', 'export const glossary = "benign";\n'),
      entry('package/src/logo.png', hidden, logoOptions),
    ];
    const local = join(root, 'local.tgz');
    const staged = join(root, 'staged.tgz');
    writeFileSync(local, gzipSync(archive(files())));
    writeFileSync(
      staged,
      gzipSync(
        archive(
          files({ checksum: (value) => value.toString(8).padStart(8, '0') }),
        ),
      ),
    );
    assert.equal(run(local, local).status, 0);
    const result = run(staged, local);
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /staged\.tgz: .*entry 3 \(package\/src\/logo\.png\) has the field checksum spelled/,
    );
  });

  it('explains its usage', () => {
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage/);
  });
});
