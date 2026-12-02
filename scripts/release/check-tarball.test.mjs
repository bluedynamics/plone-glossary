import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import {
  compareFiles,
  manifestErrors,
  missingRequiredFiles,
  readPublished,
  tarballName,
} from './check-tarball.mjs';
import { tarball } from './fixtures.mjs';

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
