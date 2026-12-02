import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { paxPath, tarball } from './fixtures.mjs';
import { compareContents, readTarball } from './tarball.mjs';

const manifest = {
  name: '@bluedynamics/plone-glossary',
  version: '1.0.0-alpha.1',
  devDependencies: {
    typescript: '^5.7.3',
    '@plone/registry': '3.2.0',
    '@plone/scripts': '4.0.3',
    '@plone/types': '2.3.0',
    '@plone/volto': '19.8.2',
  },
};
// The same manifest with the replaced workspace: entries in another order,
// as pnpm writes them at random.
const reordered = {
  ...manifest,
  devDependencies: {
    typescript: '^5.7.3',
    '@plone/registry': '3.2.0',
    '@plone/types': '2.3.0',
    '@plone/scripts': '4.0.3',
    '@plone/volto': '19.8.2',
  },
};
const entries = (pkg, extra = []) => [
  ['package/package.json', JSON.stringify(pkg, null, 2)],
  ['package/README.md', '# README\n'],
  ['package/src/index.ts', 'export {};\n'],
  ...extra,
];

describe('readTarball', () => {
  it('reads the files of a gzipped tarball', () => {
    const files = readTarball(tarball(entries(manifest)));
    assert.deepEqual(
      [...files.keys()],
      ['package/package.json', 'package/README.md', 'package/src/index.ts'],
    );
    assert.equal(files.get('package/README.md').toString(), '# README\n');
  });

  it('skips directories', () => {
    const files = readTarball(
      tarball([['package/src/', '', '5'], ...entries(manifest)]),
    );
    assert.equal(files.size, 3);
  });

  it('takes a long path from a pax header', () => {
    const long = `package/${'a'.repeat(120)}.ts`;
    const files = readTarball(tarball([paxPath(long), [long, 'x\n']]));
    assert.deepEqual([...files.keys()], [long]);
  });

  it('refuses links and other special entries', () => {
    assert.throws(
      () => readTarball(tarball([['package/link', '', '2']])),
      /type 2: package\/link/,
    );
  });
});

describe('compareContents', () => {
  const published = readTarball(tarball(entries(manifest)));

  it('finds tarballs equal whose manifests differ in key order only', () => {
    const packed = readTarball(tarball(entries(reordered)));
    assert.notDeepEqual(
      packed.get('package/package.json'),
      published.get('package/package.json'),
    );
    assert.deepEqual(compareContents(published, packed), []);
  });

  it('reports a file whose content differs', () => {
    const changed = entries(manifest).map(([name, content]) =>
      name === 'package/src/index.ts'
        ? [name, 'export const x = 1;\n']
        : [name, content],
    );
    assert.deepEqual(
      compareContents(published, readTarball(tarball(changed))),
      ['package/src/index.ts differs'],
    );
  });

  it('reports a file that only one of them has', () => {
    const packed = readTarball(
      tarball(entries(manifest, [['package/extra.js', '\n']])),
    );
    assert.deepEqual(compareContents(published, packed), [
      'package/extra.js is only in the second',
    ]);
    assert.deepEqual(compareContents(packed, published), [
      'package/extra.js is only in the first',
    ]);
  });

  it('reports a manifest with a changed value', () => {
    const packed = readTarball(
      tarball(entries({ ...manifest, version: '1.0.0-alpha.2' })),
    );
    assert.deepEqual(compareContents(published, packed), [
      'package/package.json differs',
    ]);
  });

  it('reports a manifest that is not JSON', () => {
    const broken = entries(manifest).map(([name, content]) =>
      name === 'package/package.json' ? [name, '{'] : [name, content],
    );
    assert.deepEqual(compareContents(published, readTarball(tarball(broken))), [
      'package/package.json differs',
    ]);
  });
});
