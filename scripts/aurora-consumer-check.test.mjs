import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  auroraManifest,
  countMarkerInFolder,
  missingAddons,
  missingRoutes,
  oneCopyFailures,
  versionsOf,
} from './aurora-consumer-check.mjs';

const lock = (...keys) =>
  `lockfileVersion: '9.0'\n\npackages:\n\n${keys
    .map((key) => `  ${key}:\n    resolution: {integrity: x}\n`)
    .join(
      '\n',
    )}\nsnapshots:\n\n  react-aria@3.99.0(react@19):\n    dependencies: {}\n`;

describe('versionsOf', () => {
  it('finds one version of a package', () => {
    assert.deepEqual(versionsOf(lock('react-aria@3.54.0'), 'react-aria'), [
      '3.54.0',
    ]);
  });

  it('finds the versions of a scoped package, and reads only the packages section', () => {
    const text = lock(
      "'@plone/registry@4.0.0-alpha.12'",
      "'@plone/registry@4.0.0-alpha.11'",
      'react-aria-components@1.22.1',
    );
    assert.deepEqual(versionsOf(text, '@plone/registry'), [
      '4.0.0-alpha.11',
      '4.0.0-alpha.12',
    ]);
    assert.deepEqual(versionsOf(text, 'react-aria'), []);
  });
});

describe('oneCopyFailures', () => {
  it('passes when each package has one version', () => {
    assert.deepEqual(
      oneCopyFailures(lock('react-aria@3.54.0'), ['react-aria']),
      [],
    );
  });

  it('names both versions of a package that has two', () => {
    const failures = oneCopyFailures(
      lock('react-aria@3.53.1', 'react-aria@3.54.0'),
      ['react-aria'],
    );
    assert.equal(failures.length, 1);
    assert.match(failures[0], /react-aria/);
    assert.match(failures[0], /3\.53\.1/);
    assert.match(failures[0], /3\.54\.0/);
  });

  it('fails for a package that the lockfile does not hold', () => {
    const failures = oneCopyFailures(lock('react-aria@3.54.0'), [
      'react-i18next',
    ]);
    assert.match(failures[0], /react-i18next/);
  });
});

describe('countMarkerInFolder', () => {
  const folder = mkdtempSync(join(tmpdir(), 'aurora-check-test-'));
  after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'assets'));
  writeFileSync(join(folder, 'index.js'), 'a [data-glossary= b');
  writeFileSync(join(folder, 'assets/x.js'), '[data-glossary=[data-glossary=');
  writeFileSync(join(folder, 'assets/x.css'), '[data-glossary=');

  it('counts the marker in the JavaScript files below the folder', () => {
    assert.equal(countMarkerInFolder(folder, '[data-glossary='), 3);
  });
});

describe('missingRoutes', () => {
  const routes = [
    {
      type: 'layout',
      children: [{ type: 'route', path: '@glossary-terms', file: 'a' }],
    },
    { type: 'prefix', path: 'x', children: [] },
  ];

  it('passes when every route is in the tree', () => {
    assert.deepEqual(missingRoutes(routes, ['@glossary-terms']), []);
  });

  it('names a route that is missing', () => {
    assert.deepEqual(
      missingRoutes(routes, ['@glossary-terms', '@glossary-tooltip-terms']),
      ['@glossary-tooltip-terms'],
    );
  });
});

describe('missingAddons', () => {
  it('names the add-ons that the registry does not list', () => {
    assert.deepEqual(
      missingAddons([{ name: 'a' }, { name: 'b' }], ['a', 'c']),
      ['c'],
    );
  });
});

describe('auroraManifest', () => {
  const app = {
    name: 'app',
    private: true,
    scripts: { build: 'react-router build', test: 'x' },
    dependencies: {
      '@bluedynamics/plone-glossary-aurora': 'workspace:*',
      '@bluedynamics/plone-glossary-aurora-app-policy': 'workspace:*',
      react: '^19.2.7',
    },
    devDependencies: { cypress: '1', typescript: '^5' },
    pnpm: { overrides: { '@types/react': '^19.2.0' } },
    packageManager: 'pnpm@10',
  };
  const manifest = auroraManifest({
    app,
    adapterTarball: '/t/a.tgz',
    coreTarball: '/t/c.tgz',
  });

  it('takes the adapter and the core from tarballs and the policy by link', () => {
    assert.equal(
      manifest.dependencies['@bluedynamics/plone-glossary-aurora'],
      'file:/t/a.tgz',
    );
    assert.equal(
      manifest.dependencies['@bluedynamics/plone-glossary-aurora-app-policy'],
      'link:./policy',
    );
    assert.equal(
      manifest.pnpm.overrides['@bluedynamics/plone-glossary-core'],
      'file:/t/c.tgz',
    );
  });

  it('keeps the override of the types and the build script, and drops Cypress and the other scripts', () => {
    assert.equal(manifest.pnpm.overrides['@types/react'], '^19.2.0');
    assert.deepEqual(Object.keys(manifest.scripts), ['build']);
    assert.deepEqual(Object.keys(manifest.devDependencies), ['typescript']);
    assert.equal(manifest.packageManager, 'pnpm@10');
  });
});
