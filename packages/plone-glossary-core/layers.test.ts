// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';

// The root of the core package, with the layers core/ and react/ in it.
const packageRoot = path.resolve(__dirname);

// The ESLint rules of the layers: the import declarations, and the syntax
// of imports that no-restricted-imports does not see.
const LAYER_RULES = ['no-restricted-imports', 'no-restricted-syntax'];

// The configuration of the repository, without a rule that the test does not
// read: `@typescript-eslint/no-unused-vars` of Volto's configuration (plugin
// 5.x) walks the nodes of the newer parser and writes a deprecation warning
// for each kind of import that the snippets below use.
const eslint = new ESLint({
  overrideConfig: { rules: { '@typescript-eslint/no-unused-vars': 'off' } },
});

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
  ['react/x.tsx', "import { createMatcher } from '../core';", 0],
  ['react/x.tsx', "import { createMatcher } from '../core/matcher';", 0],
  ['react/x.tsx', "import { PlainText } from './PlainText';", 0],
  ['volto/x.tsx', "import config from '@plone/volto/registry';", 0],
  // core and react import statically only, which the patterns check.
  ['core/x.ts', "const a = import('./matcher');", 1],
  ['react/x.tsx', "const a = require('react');", 1],
  ['volto/x.tsx', "const a = import('../react');", 0],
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
    packages: ['react', 'react-dom', 'react-aria-components'],
  },
};

const isTestFile = (file: string) =>
  /\.test\.tsx?$/.test(file) || path.basename(file) === 'test-utils.ts';

/** The non-test source files below `dir`. */
function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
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

describe.each(Object.entries(LAYERS))('the %s layer', (name, layer) => {
  it('imports only what the layer rule allows', () => {
    const files = sourceFiles(path.join(packageRoot, name));
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      leavingImports(file, fs.readFileSync(file, 'utf8'), layer).map(
        (specifier) => `${path.relative(packageRoot, file)}: ${specifier}`,
      ),
    );
    expect(found).toEqual([]);
  });
});

describe('the independent check', () => {
  it.each(leaving)('%s: %s leaves the layer', (file, code) => {
    const name = file.split('/')[0];
    expect(
      leavingImports(path.join(packageRoot, file), code, LAYERS[name]),
    ).toHaveLength(1);
  });

  it.each([
    ['core/x.ts', "import { a } from './types';"],
    ['core/x.ts', "import { a } from '.';"],
    ['react/x.tsx', "import { a } from '../core';"],
    ['react/x.tsx', "import type { Matcher } from '../core/matcher';"],
    ['react/x.tsx', "import { renderToString } from 'react-dom/server';"],
    ['react/x.tsx', "import { Popover } from 'react-aria-components';"],
  ])('%s: %s stays inside', (file, code) => {
    const name = file.split('/')[0];
    expect(
      leavingImports(path.join(packageRoot, file), code, LAYERS[name]),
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
