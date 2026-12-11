import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CORE_MARKER,
  consumerManifest,
  countOccurrences,
} from './consumer-check.mjs';

const core = join(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/plone-glossary-core',
);

const sourceText = () =>
  readdirSync(core, { recursive: true })
    .filter(
      (name) =>
        /\.tsx?$/.test(name) &&
        !/(^|\/)(node_modules|coverage)\//.test(name) &&
        !/\.test\.tsx?$/.test(name) &&
        !name.endsWith('test-utils.ts'),
    )
    .map((name) => readFileSync(join(core, name), 'utf8'))
    .join('\n');

describe('CORE_MARKER', () => {
  it('occurs once in the core source files taken together', () => {
    assert.equal(countOccurrences(sourceText(), CORE_MARKER), 1);
  });
});

describe('countOccurrences', () => {
  it('counts the occurrences', () => {
    assert.equal(countOccurrences('a-b-a', 'a'), 2);
  });

  it('counts none in an empty text', () => {
    assert.equal(countOccurrences('', 'a'), 0);
  });
});

describe('consumerManifest', () => {
  const options = {
    adapterTarball: '/t/adapter.tgz',
    coreTarball: '/t/core.tgz',
    packageManager: 'pnpm@10.0.0+sha512.abc',
  };

  it('lists the adapter and overrides the core for the direct shape', () => {
    const manifest = consumerManifest({ ...options, shape: 'direct' });
    assert.deepEqual(manifest.dependencies, {
      '@plone/volto': 'workspace:*',
      '@plone/registry': 'workspace:*',
      '@bluedynamics/plone-glossary': 'file:/t/adapter.tgz',
    });
    assert.equal(
      manifest.pnpm.overrides['@bluedynamics/plone-glossary-core'],
      'file:/t/core.tgz',
    );
    assert.equal(manifest.packageManager, options.packageManager);
  });

  it('lists only the policy package for the policy shape', () => {
    const manifest = consumerManifest({ ...options, shape: 'policy' });
    assert.equal(manifest.dependencies['consumer-policy'], 'workspace:*');
    assert.deepEqual(
      Object.keys(manifest.dependencies).filter((name) =>
        name.startsWith('@bluedynamics'),
      ),
      [],
    );
    assert.equal(
      manifest.pnpm.overrides['@bluedynamics/plone-glossary-core'],
      'file:/t/core.tgz',
    );
  });

  it('keeps the other pnpm settings and overrides it is given', () => {
    const manifest = consumerManifest({
      ...options,
      shape: 'direct',
      pnpm: { overrides: { x: '1' }, ignoredBuiltDependencies: ['y'] },
    });
    assert.equal(manifest.pnpm.overrides.x, '1');
    assert.deepEqual(manifest.pnpm.ignoredBuiltDependencies, ['y']);
  });
});
