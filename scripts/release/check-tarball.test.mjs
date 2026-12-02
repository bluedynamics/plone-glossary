import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareFiles,
  manifestErrors,
  missingRequiredFiles,
  tarballName,
} from './check-tarball.mjs';

const name = '@bluedynamics/plone-glossary';
const version = '1.0.0-alpha.2';
const manifest = (fields = {}) =>
  JSON.stringify({
    name,
    version,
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
    assert.deepEqual(manifestErrors(manifest(), { name, version }), []);
  });

  it('reports another name or version', () => {
    const errors = manifestErrors(
      manifest({ name: '@bluedynamics/other', version: '1.0.0' }),
      { name, version },
    );
    assert.equal(errors.length, 2);
    assert.match(errors[0], /@bluedynamics\/other/);
    assert.match(errors[1], /1\.0\.0/);
  });

  it('reports a workspace: specifier that pnpm did not replace', () => {
    const errors = manifestErrors(
      manifest({ devDependencies: { '@plone/volto': 'workspace:*' } }),
      { name, version },
    );
    assert.match(errors.join('\n'), /devDependencies @plone\/volto/);
  });

  it('reports workspace: anywhere else in the manifest', () => {
    const errors = manifestErrors(manifest({ description: 'workspace:*' }), {
      name,
      version,
    });
    assert.match(errors.join('\n'), /workspace:/);
  });

  it('reports a manifest that is not JSON', () => {
    assert.match(manifestErrors('{', { name, version })[0], /not JSON/);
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
