import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  auroraManifest,
  copiesOf,
  countMarkerInFolder,
  missingAddons,
  missingRoutes,
  oneCopyFailures,
} from './aurora-consumer-check.mjs';

/** A key of the lockfile, quoted when it starts with `@`, as pnpm writes it. */
const quoted = (key) => (key.startsWith('@') ? `'${key}'` : key);

/**
 * A pnpm lockfile with the snapshots `keys`, such as
 * `react-aria@3.54.0(react@19.2.0)`, and each of their versions once in
 * `packages:`, as pnpm writes them.
 */
const lock = (...keys) => {
  const versions = [...new Set(keys.map((key) => key.replace(/\(.*$/, '')))];
  return [
    "lockfileVersion: '9.0'",
    '',
    'packages:',
    '',
    ...versions.flatMap((version) => [
      `  ${quoted(version)}:`,
      '    resolution: {integrity: x}',
      '',
    ]),
    'snapshots:',
    '',
    ...keys.flatMap((key) => [
      `  ${quoted(key)}:`,
      '    dependencies:',
      '      react-aria: 3.54.0(react@19.2.0)',
      '',
    ]),
  ].join('\n');
};

describe('copiesOf', () => {
  it('finds the one copy of a package', () => {
    assert.deepEqual(
      copiesOf(lock('react-aria@3.54.0(react@19.2.0)'), 'react-aria'),
      ['react-aria@3.54.0(react@19.2.0)'],
    );
  });

  it('finds each copy of a scoped package with its peers, and no other package', () => {
    const text = lock(
      '@plone/registry@4.0.0-alpha.12(vite@8.4.2)',
      '@plone/registry@4.0.0-alpha.11',
      'react-aria-components@1.22.1(react@19.2.0)',
    );
    assert.deepEqual(copiesOf(text, '@plone/registry'), [
      '@plone/registry@4.0.0-alpha.11',
      '@plone/registry@4.0.0-alpha.12(vite@8.4.2)',
    ]);
    // Neither react-aria-components nor the dependencies of a snapshot.
    assert.deepEqual(copiesOf(text, 'react-aria'), []);
  });

  it('reads the snapshots, not the packages section', () => {
    const text = lock('react-aria@3.54.0(react@19.2.0)').replace(
      'packages:\n',
      'packages:\n\n  react-aria@3.53.1:\n    resolution: {integrity: x}\n',
    );
    assert.deepEqual(copiesOf(text, 'react-aria'), [
      'react-aria@3.54.0(react@19.2.0)',
    ]);
  });
});

describe('oneCopyFailures', () => {
  it('passes when each package has one snapshot', () => {
    assert.deepEqual(
      oneCopyFailures(
        lock(
          'react-aria@3.54.0(react@19.2.0)',
          '@plone/registry@4.0.0-alpha.12(vite@8.4.2)',
        ),
        ['react-aria', '@plone/registry'],
      ),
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

  // pnpm installs one folder per snapshot: one version with two sets of
  // peers is two copies, each with a module state of its own.
  it('names both copies of one version that has two sets of peers', () => {
    const text = [
      "lockfileVersion: '9.0'",
      '',
      'packages:',
      '',
      "  '@plone/registry@4.0.0-alpha.12':",
      '    resolution: {integrity: x}',
      '',
      'snapshots:',
      '',
      "  '@plone/registry@4.0.0-alpha.12(vite@7.3.8)':",
      '    dependencies:',
      '      vite: 7.3.8',
      '',
      "  '@plone/registry@4.0.0-alpha.12(vite@8.4.2)': {}",
      '',
    ].join('\n');
    const failures = oneCopyFailures(text, ['@plone/registry']);
    assert.equal(failures.length, 1);
    assert.match(failures[0], /2 copies of @plone\/registry/);
    assert.ok(
      failures[0].includes('@plone/registry@4.0.0-alpha.12(vite@7.3.8)'),
      failures[0],
    );
    assert.ok(
      failures[0].includes('@plone/registry@4.0.0-alpha.12(vite@8.4.2)'),
      failures[0],
    );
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
