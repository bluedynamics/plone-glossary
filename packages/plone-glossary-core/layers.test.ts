// @vitest-environment node
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { coreLayerOverrides } from './eslint-layers.cjs';

// The root of the core package, with the layers core/ and react/ in it.
const packageRoot = path.resolve(__dirname);

// The ESLint rules of the layers: the import declarations, and the syntax
// of imports that no-restricted-imports does not see.
const LAYER_RULES = ['no-restricted-imports', 'no-restricted-syntax'];

// The layer rules of the core package, from its own module: the test lints
// without the repository's .eslintrc.js, which needs Volto, so that it runs in
// any workspace that installs the core. The rules that Volto's configuration
// adds on top are not part of the layers.
// The package's ESLint is version 8, whose options are the legacy ones; the
// types of the package @types/eslint describe version 9's flat options for
// the class.
const options: ESLint.LegacyOptions = {
  useEslintrc: false,
  cwd: packageRoot,
  overrideConfig: {
    parser: createRequire(import.meta.url).resolve('@typescript-eslint/parser'),
    parserOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      ecmaFeatures: { jsx: true },
    },
    overrides: coreLayerOverrides(''),
  },
};
const eslint = new ESLint(options as ESLint.Options);

/** The number of imports in `code` that the ESLint layer rules report. */
const lint = async (file: string, code: string) => {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(packageRoot, file),
  });
  // One import can match more than one pattern group.
  return new Set(
    result.messages
      .filter((m) => m.ruleId !== null && LAYER_RULES.includes(m.ruleId))
      .map((m) => m.line),
  ).size;
};

// Imports that leave the layer, in the spellings the rule must catch.
const leaving: [string, string][] = [
  ['core/x.ts', "import { a } from '../react';"],
  ['core/x.ts', "import { a } from '../volto';"],
  ['core/x.ts', "import { a } from '../../src/volto/a';"],
  ['core/x.ts', "import a from '..';"],
  ['core/x.ts', "import a from '../';"],
  ['core/x.ts', "import a from '../index.ts';"],
  ['core/x.ts', "import '../styles/glossary.css';"],
  ['core/x.ts', "import { a } from './../react';"],
  ['core/x.ts', "import { a } from '..//react';"],
  ['core/x.ts', "import { a } from '/abs/src/react';"],
  ['core/x.ts', "export { a } from '../react';"],
  ['core/x.ts', "const a = import('../volto/settings');"],
  ['core/x.ts', "const a = require('../volto/settings');"],
  ['core/x.ts', "import a = require('../volto/settings');"],
  ['core/x.ts', "type A = import('../volto/settings').B;"],
  ['react/x.tsx', "import { a } from '../volto';"],
  ['react/x.tsx', "import { a } from '../../src/volto/a';"],
  ['react/x.tsx', "import a from '..';"],
  ['react/x.tsx', "import a from '../';"],
  ['react/x.tsx', "import a from '../index.ts';"],
  ['react/x.tsx', "import '../styles/glossary.css';"],
  ['react/x.tsx', "import { a } from './../volto';"],
  ['react/x.tsx', "import { a } from '../core/../volto';"],
  ['react/x.tsx', "import { a } from '..//volto';"],
  ['react/x.tsx', "import { a } from '../corex';"],
  ['react/x.tsx', "import { a } from '/abs/src/volto';"],
  ['react/x.tsx', "import { a } from 'reactx';"],
  ['react/x.tsx', "export { a } from '../volto';"],
  ['react/x.tsx', "const a = import('../volto/settings');"],
  ['react/x.tsx', "const a = require('../volto/settings');"],
  ['react/x.tsx', "import a = require('../volto/settings');"],
  ['react/x.tsx', "type A = import('../volto/settings').B;"],
  ['index.ts', "import config from '@plone/volto/registry';"],
  ['index.ts', "import React from 'react';"],
  ['index.ts', "import { a } from './styles/x';"],
  ['index.ts', "import { a } from '../x';"],
  ['other/x.ts', "import React from 'react';"],
  ['other/x.ts', "import { a } from '../core';"],
];

it.each([
  ['core/x.ts', "import React from 'react';", 1],
  ['core/x.ts', "import { a } from '../react/a';", 1],
  ['core/x.ts', "import { a } from './types';", 0],
  ['core/x.ts', "import { a } from '.';", 0],
  ['react/x.tsx', "import config from '@plone/volto/registry';", 1],
  ['react/x.tsx', "import { useSelector } from 'react-redux';", 1],
  ['react/x.tsx', "import { a } from '../volto/a';", 1],
  ['react/x.tsx', "import React from 'react';", 0],
  ['react/x.tsx', "import { renderToString } from 'react-dom/server';", 0],
  ['react/x.tsx', "import { Popover } from 'react-aria-components';", 0],
  ['react/x.tsx', "import { useUNSAFE_PortalContext } from 'react-aria';", 0],
  // react-aria's own packages are not the one package that the layer allows.
  ['react/x.tsx', "import { useOverlay } from '@react-aria/overlays';", 1],
  ['react/x.tsx', "import { createMatcher } from '../core';", 0],
  ['react/x.tsx', "import { createMatcher } from '../core/matcher';", 0],
  ['react/x.tsx', "import { PlainText } from './PlainText';", 0],
  // The two version 1 cases for a Volto file, kept: they guard that no
  // override of the core package reaches a file outside it. Their file
  // moved from the core package's own volto/ folder, which is now an
  // 'other' folder with the strictest rule (see below), to the Volto app's
  // folder volto/ of the repository, where ESLint applies none of them.
  ['../../volto/x.tsx', "import config from '@plone/volto/registry';", 0],
  // core and react import statically only, which the patterns check.
  ['core/x.ts', "const a = import('./matcher');", 1],
  ['react/x.tsx', "const a = require('react');", 1],
  ['../../volto/x.tsx', "const a = import('../react');", 0],
  // The root files of the package import './core' and './react' at most.
  ['index.ts', "import { a } from './core';", 0],
  ['index.ts', "import { a } from './react';", 0],
  // A file in any other folder may not leave its folder or use a package.
  ['other/x.ts', "import { a } from './y';", 0],
  // The folder volto/ of the core package, where the version 1 cases above
  // used to lie, is such a folder now.
  ['volto/x.tsx', "import config from '@plone/volto/registry';", 1],
  ['volto/x.tsx', "const a = import('../react');", 1],
  ['core/x.test.ts', "import React from 'react';", 0],
  ['react/test-utils.ts', "import config from '@plone/volto/registry';", 0],
  ...leaving.map(([file, code]): [string, string, number] => [file, code, 1]),
])('%s: %s -> %i layer violations', async (file, code, expected) => {
  expect(await lint(file, code)).toBe(expected);
});

// An independent check of the same rule: the imports of the layers' source
// files, resolved, not matched as written.

interface Layer {
  /** The layers whose files the layer may import. */
  layers: string[];
  /** The packages the layer may import, with their subpaths. */
  packages: string[];
}

const LAYERS: Record<string, Layer> = {
  core: { layers: ['core'], packages: [] },
  react: {
    layers: ['core', 'react'],
    packages: ['react', 'react-dom', 'react-aria-components', 'react-aria'],
  },
  // The files at the root of the package, the entry: './core' and './react'.
  root: { layers: ['core', 'react'], packages: [] },
};

/**
 * The layer of a source file, from its path relative to the package: `core`,
 * `react`, `root` for a file directly in the package, and for a file in any
 * other folder a layer of its own that allows that folder only.
 */
function layerOf(relativeFile: string): Layer {
  const [first, ...rest] = relativeFile.split('/');
  if (rest.length === 0) return LAYERS.root;
  return LAYERS[first] ?? { layers: [first], packages: [] };
}

const isTestFile = (file: string) =>
  /\.test\.tsx?$/.test(file) || path.basename(file) === 'test-utils.ts';

/** The non-test source files below `dir`, but not node_modules or coverage. */
function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => !/(^|\/)(node_modules|coverage)(\/|$)/.test(name))
    .map((name) => path.join(dir, name))
    .filter((file) => /\.tsx?$/.test(file) && !isTestFile(file));
}

const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/**
 * The specifiers of the imports, re-exports, dynamic imports and requires in
 * `code` of the file `file` that leave what `layer` may import.
 */
function leavingImports(file: string, code: string, layer: Layer): string[] {
  const { importedFiles } = ts.preProcessFile(code, true, true);
  return importedFiles
    .map(({ fileName }) => fileName)
    .filter((specifier) => {
      if (!specifier.startsWith('.') && !path.isAbsolute(specifier)) {
        return !layer.packages.includes(packageOf(specifier));
      }
      const target = path.resolve(path.dirname(file), specifier);
      return !layer.layers.some((name) => {
        const root = path.join(packageRoot, name);
        return target === root || target.startsWith(root + path.sep);
      });
    });
}

describe('every source file of the core package', () => {
  it('imports only what the rule of its layer allows', () => {
    const files = sourceFiles(packageRoot);
    expect(files.length).toBeGreaterThan(0);
    // The three layers all have source, so that the classification is
    // exercised: a root file, core and react.
    const kinds = new Set(
      files.map((file) => path.relative(packageRoot, file).split('/')[0]),
    );
    expect(kinds).toContain('core');
    expect(kinds).toContain('react');
    expect(kinds).toContain('index.ts');
    const found = files.flatMap((file) => {
      const relative = path.relative(packageRoot, file);
      return leavingImports(
        file,
        fs.readFileSync(file, 'utf8'),
        layerOf(relative),
      ).map((specifier) => `${relative}: ${specifier}`);
    });
    expect(found).toEqual([]);
  });
});

describe('the independent check', () => {
  it.each(leaving)('%s: %s leaves the layer', (file, code) => {
    expect(
      leavingImports(path.join(packageRoot, file), code, layerOf(file)),
    ).toHaveLength(1);
  });

  it.each([
    ['core/x.ts', "import { a } from './types';"],
    ['core/x.ts', "import { a } from '.';"],
    ['react/x.tsx', "import { a } from '../core';"],
    ['react/x.tsx', "import type { Matcher } from '../core/matcher';"],
    ['react/x.tsx', "import { renderToString } from 'react-dom/server';"],
    ['react/x.tsx', "import { Popover } from 'react-aria-components';"],
    ['react/x.tsx', "import { useUNSAFE_PortalContext } from 'react-aria';"],
    ['index.ts', "import { a } from './core';"],
    ['index.ts', "import { a } from './react';"],
    ['other/x.ts', "import { a } from './y';"],
  ])('%s: %s stays inside', (file, code) => {
    expect(
      leavingImports(path.join(packageRoot, file), code, layerOf(file)),
    ).toEqual([]);
  });

  it('finds type imports, dynamic imports and requires', () => {
    const code = [
      "import type { A } from '../volto/a';",
      "const b = import('../volto/b');",
      "const c = require('../volto/c');",
    ].join('\n');
    expect(
      leavingImports(path.join(packageRoot, 'react/x.tsx'), code, LAYERS.react),
    ).toEqual(['../volto/a', '../volto/b', '../volto/c']);
  });
});
