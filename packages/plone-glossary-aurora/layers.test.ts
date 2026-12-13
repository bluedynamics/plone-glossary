// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// The adapter's boundary. Every import of a source file that the package
// ships is one of three kinds: a relative path that stays inside the
// package, a package that the adapter names in its peerDependencies, or one
// of the entry points of the core package. The imports are resolved, not
// matched as written, and static imports, re-exports, dynamic imports,
// requires, `import('...')` types, and reference directives all count. The
// layers core and react are checked in the core package, in its
// layers.test.ts.

const packageRoot = path.resolve(__dirname);

const CORE_PACKAGE = '@bluedynamics/plone-glossary-core';
// The entry points of the core package that the adapter may import.
const CORE_ENTRY_POINTS = ['core', 'react', 'styles/glossary.css'].map(
  (subpath) => `${CORE_PACKAGE}/${subpath}`,
);

const manifest = JSON.parse(
  fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'),
) as { peerDependencies: Record<string, string>; files: string[] };
const PEERS = Object.keys(manifest.peerDependencies);

// The configuration of the adapter's own tests, which the package does not
// ship.
const TEST_TOOLING = ['vitest.config.mjs', 'vitest.setup.mjs'];

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;

const isTestFile = (file: string) =>
  /\.test\.tsx?$/.test(file) || path.basename(file) === 'test-utils.ts';

/**
 * The non-test files below `dir` whose names match `kind`, source files by
 * default, without node_modules and coverage.
 */
function sourceFiles(dir: string, kind = SOURCE_FILE): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    const relative = path.relative(packageRoot, file);
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' || relative === 'coverage'
        ? []
        : sourceFiles(file, kind);
    }
    return kind.test(entry.name) &&
      !isTestFile(file) &&
      !TEST_TOOLING.includes(relative)
      ? [file]
      : [];
  });
}

const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/** Whether the import `specifier` of the file `file` stays inside the boundary. */
function staysInside(file: string, specifier: string): boolean {
  if (specifier.startsWith('.') || path.isAbsolute(specifier)) {
    const target = path.relative(
      packageRoot,
      path.resolve(path.dirname(file), specifier),
    );
    return (
      !target.startsWith('..') &&
      !path.isAbsolute(target) &&
      !target.split(path.sep).includes('node_modules')
    );
  }
  if (packageOf(specifier) === CORE_PACKAGE) {
    return CORE_ENTRY_POINTS.includes(specifier);
  }
  return PEERS.includes(packageOf(specifier));
}

/** The specifiers of the imports in `code` of the file `file` that cross the boundary. */
function leavingImports(file: string, code: string): string[] {
  const { importedFiles, referencedFiles, typeReferenceDirectives } =
    ts.preProcessFile(code, true, true);
  return [
    ...importedFiles.map(({ fileName }) => fileName),
    // A `/// <reference path>` names a file, a `/// <reference types>` a
    // package.
    ...referencedFiles.map(({ fileName }) =>
      fileName.startsWith('.') ? fileName : `./${fileName}`,
    ),
    ...typeReferenceDirectives.map(({ fileName }) => fileName),
  ].filter((specifier) => !staysInside(file, specifier));
}

// A relative import of a shipped file must name a file that the package
// publishes too: one that its `files` field includes and does not exclude,
// and no test and no configuration of the tests. Otherwise the package
// builds here and breaks where it is installed. npm publishes package.json
// whatever `files` says.
const ALWAYS_PUBLISHED = ['package.json'];
const INCLUDED = manifest.files.filter((entry) => !entry.startsWith('!'));
const EXCLUDED = manifest.files
  .filter((entry) => entry.startsWith('!'))
  .map((entry) => entry.slice(1));
const EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.d.ts'];

/**
 * The file that the relative import `specifier` of the file `file` names,
 * relative to the package and with forward slashes: the file itself, the
 * file with an extension, or the index of a folder, as a bundler resolves
 * it, and the path as written when none exists.
 */
function targetOf(file: string, specifier: string): string {
  const target = path.resolve(path.dirname(file), specifier);
  const found = [
    target,
    ...EXTENSIONS.map((extension) => `${target}${extension}`),
    ...EXTENSIONS.map((extension) => path.join(target, `index${extension}`)),
  ].find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
  );
  return path
    .relative(packageRoot, found ?? target)
    .split(path.sep)
    .join('/');
}

/** Whether the package publishes the file `relative`, a path in the package. */
function isPublished(relative: string): boolean {
  if (isTestFile(relative) || TEST_TOOLING.includes(relative)) return false;
  if (ALWAYS_PUBLISHED.includes(relative)) return true;
  return (
    INCLUDED.some(
      (entry) => relative === entry || relative.startsWith(`${entry}/`),
    ) && !EXCLUDED.some((pattern) => path.matchesGlob(relative, pattern))
  );
}

/** The relative imports in `code` of the file `file` that name an unpublished file. */
function unpublishedImports(file: string, code: string): string[] {
  const { importedFiles, referencedFiles } = ts.preProcessFile(
    code,
    true,
    true,
  );
  return [
    ...importedFiles.map(({ fileName }) => fileName),
    ...referencedFiles.map(({ fileName }) =>
      fileName.startsWith('.') ? fileName : `./${fileName}`,
    ),
  ]
    .filter((specifier) => specifier.startsWith('.'))
    .filter((specifier) => !isPublished(targetOf(file, specifier)));
}

// Imports that cross the boundary.
const leaving: [string, string][] = [
  ['index.ts', "import x from '../plone-glossary-core/core';"],
  ['index.ts', "import x from '@bluedynamics/plone-glossary-core/core/terms';"],
  ['index.ts', "import x from '@bluedynamics/plone-glossary';"],
  ['index.ts', "import x from 'lodash';"],
  [
    'index.ts',
    "const x = await import('@bluedynamics/plone-glossary-core/react/activation');",
  ],
  ['index.ts', "type T = import('../x').Y;"],
  ['index.ts', "const x = require('../x');"],
  ['index.ts', "import applyConfig from '@bluedynamics/plone-glossary-core';"],
  ['index.ts', "import x from '@bluedynamics/plone-glossary-core/index';"],
  ['index.ts', "import x from '@bluedynamics/plone-glossary-core//react';"],
  ['index.ts', "import '@bluedynamics/plone-glossary-core/styles/x.css';"],
  [
    'index.ts',
    "import type { A } from '@bluedynamics/plone-glossary-core/react/test-utils';",
  ],
  ['index.ts', "export * from '../plone-glossary/src';"],
  ['index.ts', "export { a } from '../../volto/demo/src/a';"],
  ['index.ts', "import x from '/abs/packages/plone-glossary-core/react';"],
  ['index.ts', "import x from './node_modules/react';"],
  ['index.ts', "import fs from 'node:fs';"],
  ['index.ts', "import x from '@plone/registryx';"],
  ['index.ts', "import x from '@plone/volto/registry';"],
  ['index.ts', '/// <reference path="../x.d.ts" />'],
  ['index.ts', '/// <reference types="vite/client" />'],
  ['config/server.ts', "import x from '../../plone-glossary-core/core';"],
  ['routes/x/y.tsx', "import x from '../../../x';"],
];

// Imports that stay inside the boundary.
const allowed: [string, string][] = [
  ['index.ts', "import x from './config/server';"],
  ['index.ts', "import pkg from './package.json';"],
  ['config/server.ts', "import x from '../index';"],
  ['config/server.ts', "import x from '..';"],
  ['routes/x/y.tsx', "import x from '../../components/z';"],
  ['index.ts', "import { a } from '@bluedynamics/plone-glossary-core/core';"],
  ['index.ts', "import { a } from '@bluedynamics/plone-glossary-core/react';"],
  [
    'index.ts',
    "import '@bluedynamics/plone-glossary-core/styles/glossary.css';",
  ],
  // A dynamic import of an entry point is allowed: the boundary names the
  // package's entry points, not the syntax of the import.
  ['index.ts', "const a = import('@bluedynamics/plone-glossary-core/react');"],
  ['index.ts', "import type { ConfigType } from '@plone/registry';"],
  ['index.ts', "import { useRouteLoaderData } from 'react-router';"],
  ['index.ts', "import { hydrateRoot } from 'react-dom/client';"],
  ['index.ts', "import { jsx } from 'react/jsx-runtime';"],
  ['index.ts', "import type { Content } from '@plone/types';"],
  ['index.ts', '/// <reference path="./types.d.ts" />'],
];

describe('the source of the adapter', () => {
  const files = sourceFiles(packageRoot);
  const relative = files.map((file) => path.relative(packageRoot, file));

  it('is found, without tests and without the configuration of the tests', () => {
    expect(relative).toContain('index.ts');
    expect(relative).not.toContain('index.test.ts');
    expect(relative).not.toContain('layers.test.ts');
    expect(relative).not.toContain('vitest.config.mjs');
    expect(relative.some((file) => file.includes('node_modules'))).toBe(false);
  });

  it('imports only its own files, its peers, and the entry points of the core', () => {
    const found = files.flatMap((file) =>
      leavingImports(file, fs.readFileSync(file, 'utf8')).map(
        (specifier) => `${path.relative(packageRoot, file)}: ${specifier}`,
      ),
    );
    expect(found).toEqual([]);
  });

  it('is published, and imports only files that are published too', () => {
    const unpublished = files.flatMap((file) =>
      unpublishedImports(file, fs.readFileSync(file, 'utf8')).map(
        (specifier) => `${path.relative(packageRoot, file)}: ${specifier}`,
      ),
    );
    expect(unpublished).toEqual([]);
    expect(relative.filter((file) => !isPublished(file))).toEqual([]);
  });
});

// Relative imports of files that the package does not publish.
const unpublished: [string, string][] = [
  ['index.ts', "import x from './vitest.setup.mjs';"],
  ['index.ts', "import config from './vitest.config.mjs';"],
  ['index.ts', "import { jwt } from './test-utils';"],
  ['routes/tooltipTerms.ts', "import { jwt } from '../test-utils';"],
  ['index.ts', "import x from './index.test';"],
  ['server/x.server.ts', "import x from './session.server.test';"],
  ['server/x.server.ts', "import x from './session.server.test.ts';"],
  ['index.ts', "import x from './tsconfig.json';"],
  ['index.ts', "import x from './coverage/x';"],
  ['index.ts', "import x from './helpers/x';"],
  ['index.ts', "export { x } from './other';"],
  ['index.ts', "const x = import('./layers.test');"],
  ['index.ts', "const x = require('./peers.test');"],
  ['index.ts', '/// <reference path="./types.test.ts" />'],
];

// Relative imports of files that the package publishes.
const published: [string, string][] = [
  ['index.ts', "import x from './config/server';"],
  ['index.ts', "import x from './config/server.ts';"],
  ['routes/tooltipTerms.ts', "import { a } from '../server/navroot.server';"],
  ['routes/tooltipTerms.ts', "import { a } from '../server/x';"],
  ['config/server.ts', "import x from '..';"],
  ['config/server.ts', "import x from '../index';"],
  ['index.ts', "import pkg from './package.json';"],
];

describe('the check of what is published', () => {
  it.each(unpublished)('%s: %s names an unpublished file', (file, code) => {
    expect(unpublishedImports(path.join(packageRoot, file), code)).toHaveLength(
      1,
    );
  });

  it.each(published)('%s: %s names a published file', (file, code) => {
    expect(unpublishedImports(path.join(packageRoot, file), code)).toEqual([]);
  });

  it('leaves imports of packages to the boundary', () => {
    expect(
      unpublishedImports(
        path.join(packageRoot, 'index.ts'),
        "import { data } from 'react-router';",
      ),
    ).toEqual([]);
  });
});

describe('the check', () => {
  it.each(leaving)('%s: %s crosses the boundary', (file, code) => {
    expect(leavingImports(path.join(packageRoot, file), code)).toHaveLength(1);
  });

  it.each(allowed)('%s: %s stays inside', (file, code) => {
    expect(leavingImports(path.join(packageRoot, file), code)).toEqual([]);
  });

  it('finds type imports, dynamic imports, requires, and import types', () => {
    const code = [
      "import type { A } from '../plone-glossary-core/react';",
      "const b = import('@bluedynamics/plone-glossary-core');",
      "const c = require('../../x');",
      "let d: typeof import('lodash');",
    ].join('\n');
    expect(leavingImports(path.join(packageRoot, 'index.ts'), code)).toEqual([
      '../plone-glossary-core/react',
      '@bluedynamics/plone-glossary-core',
      '../../x',
      'lodash',
    ]);
  });
});

// The stylesheets. Aurora's registry imports each add-on's
// `styles/publicui.css`, and the bundler resolves its `@import` rules as it
// resolves the imports of a script. A stylesheet that the package ships may
// import the core only as the core's stylesheet, and otherwise only files of
// the adapter that the package publishes: no other package, and no file
// outside the package.

const STYLESHEET = /\.css$/;
const CORE_STYLESHEET = `${CORE_PACKAGE}/styles/glossary.css`;

/** The addresses of the `@import` rules of the stylesheet `css`, without comments. */
function styleImports(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return Array.from(
    code.matchAll(/@import\s*(?:url\(\s*)?(["']?)([^"')\s;]+)\1/gi),
    (match) => match[2],
  );
}

/**
 * The `@import` addresses in `css` of the stylesheet `file` that it may not
 * import: anything but the core's stylesheet, as written, and a relative
 * path to a file that the package publishes. An address without `./` is
 * refused, since a bundler may take it for a file or for a package.
 */
function refusedStyleImports(file: string, css: string): string[] {
  return styleImports(css).filter(
    (address) =>
      address !== CORE_STYLESHEET &&
      !(
        address.startsWith('.') &&
        staysInside(file, address) &&
        isPublished(targetOf(file, address))
      ),
  );
}

describe('the stylesheets of the adapter', () => {
  const sheets = sourceFiles(packageRoot, STYLESHEET);
  const relative = sheets.map((file) => path.relative(packageRoot, file));

  it('are found, without the coverage report', () => {
    expect(relative).toContain('styles/publicui.css');
    expect(relative.some((file) => file.startsWith('coverage'))).toBe(false);
  });

  it("are published, and import only the core's stylesheet and published files", () => {
    const refused = sheets.flatMap((file) =>
      refusedStyleImports(file, fs.readFileSync(file, 'utf8')).map(
        (address) => `${path.relative(packageRoot, file)}: ${address}`,
      ),
    );
    expect(refused).toEqual([]);
    expect(relative.filter((file) => !isPublished(file))).toEqual([]);
  });
});

// `@import` rules that a stylesheet of the package may not have.
const refusedStyles: [string, string][] = [
  [
    'styles/publicui.css',
    "@import '@bluedynamics/plone-glossary-core/styles/other.css';",
  ],
  [
    'styles/publicui.css',
    "@import '@bluedynamics/plone-glossary-core/react/x.css';",
  ],
  [
    'styles/publicui.css',
    "@import '@bluedynamics/plone-glossary-core//styles/glossary.css';",
  ],
  [
    'styles/publicui.css',
    "@import '../../plone-glossary-core/styles/glossary.css';",
  ],
  ['styles/publicui.css', "@import '@plone/layout/styles/publicui.css';"],
  ['styles/publicui.css', "@import 'react-aria-components/x.css';"],
  ['styles/publicui.css', "@import 'theme.css';"],
  ['styles/publicui.css', "@import '/abs/styles/x.css';"],
  ['styles/publicui.css', '@import url(https://example.com/x.css);'],
  ['styles/publicui.css', "@import '../coverage/base.css';"],
  ['styles/publicui.css', "@import '../node_modules/x/y.css';"],
  ['styles/publicui.css', "@import '../helpers/x.css';"],
  ['styles/x/y.css', "@import '../../../x.css';"],
  ['styles/publicui.css', "@IMPORT 'theme.css';"],
  ['styles/publicui.css', '@import"theme.css";'],
];

// `@import` rules that a stylesheet of the package may have.
const allowedStyles: [string, string][] = [
  [
    'styles/publicui.css',
    "@import '@bluedynamics/plone-glossary-core/styles/glossary.css' layer(custom);",
  ],
  [
    'styles/publicui.css',
    '@import "@bluedynamics/plone-glossary-core/styles/glossary.css";',
  ],
  [
    'styles/publicui.css',
    "@import url('@bluedynamics/plone-glossary-core/styles/glossary.css');",
  ],
  ['styles/publicui.css', "@import './theme.css';"],
  ['styles/x/y.css', "@import '../publicui.css' layer(custom);"],
  ['styles/publicui.css', "/* @import 'theme.css'; */"],
];

describe('the check of the stylesheets', () => {
  it.each(refusedStyles)('%s: %s is refused', (file, css) => {
    expect(refusedStyleImports(path.join(packageRoot, file), css)).toHaveLength(
      1,
    );
  });

  it.each(allowedStyles)('%s: %s is allowed', (file, css) => {
    expect(refusedStyleImports(path.join(packageRoot, file), css)).toEqual([]);
  });

  it('finds every form of the rule, and none in a comment', () => {
    const css = [
      "@import 'a.css';",
      '@import "b.css" layer(custom);',
      '@import url(c.css);',
      "@import url( 'd.css' ) screen;",
      "/* @import 'e.css'; */",
      "@IMPORT 'f.css';",
      '@import"g.css";',
      '@Import URL(h.css);',
    ].join('\n');
    expect(styleImports(css)).toEqual([
      'a.css',
      'b.css',
      'c.css',
      'd.css',
      'f.css',
      'g.css',
      'h.css',
    ]);
  });
});
