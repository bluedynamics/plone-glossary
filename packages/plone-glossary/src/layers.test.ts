// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { coreLayerOverrides } from '../../plone-glossary-core/eslint-layers.cjs';

// The adapter's boundary: the source in src/ imports the core package only
// through its entry points, and no relative import leaves src/. The layers
// core and react are checked in the core package, in its layers.test.ts.

const srcRoot = path.resolve(__dirname);

const CORE_PACKAGE = '@bluedynamics/plone-glossary-core';
// The entry points of the core package that the adapter may import.
const CORE_ENTRY_POINTS = ['core', 'react', 'styles/glossary.css'].map(
  (subpath) => `${CORE_PACKAGE}/${subpath}`,
);

// The ESLint rules of the boundary: the import declarations, and the
// relative imports that resolve into another package, whatever their
// spelling.
const BOUNDARY_RULES = ['no-restricted-imports', 'import/no-relative-packages'];

// The configuration of the repository, without a rule that the test does not
// read: `@typescript-eslint/no-unused-vars` of Volto's configuration (plugin
// 5.x) walks the nodes of the newer parser and writes a deprecation warning
// for each kind of import that the snippets below use.
const eslint = new ESLint({
  overrideConfig: { rules: { '@typescript-eslint/no-unused-vars': 'off' } },
});

/** The number of imports in `code` that the ESLint boundary rules report. */
const lint = async (file: string, code: string) => {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(srcRoot, file),
  });
  // One import can match more than one rule or pattern group.
  return new Set(
    result.messages
      .filter((m) => m.ruleId !== null && BOUNDARY_RULES.includes(m.ruleId))
      .map((m) => m.line),
  ).size;
};

// Imports that cross the boundary, in the spellings the rules must catch.
const leaving: [string, string][] = [
  ['volto/x.ts', "import { a } from '../../../plone-glossary-core/react';"],
  ['volto/x.ts', "import { a } from '../../../plone-glossary-core/core';"],
  [
    'volto/x.ts',
    "import applyConfig from '@bluedynamics/plone-glossary-core';",
  ],
  [
    'volto/x.ts',
    "import { a } from '../../../../packages/plone-glossary-core/react/activation';",
  ],
  ['volto/x.ts', "import { a } from '@bluedynamics/plone-glossary-core/';"],
  [
    'volto/x.ts',
    "import { a } from '@bluedynamics/plone-glossary-core/react/activation';",
  ],
  [
    'volto/x.ts',
    "import { a } from '@bluedynamics/plone-glossary-core/core/matcher';",
  ],
  ['volto/x.ts', "import a from '@bluedynamics/plone-glossary-core/index';"],
  ['volto/x.ts', "import '@bluedynamics/plone-glossary-core/styles';"],
  ['volto/x.ts', "import '@bluedynamics/plone-glossary-core/styles/x.css';"],
  [
    'volto/x.ts',
    "import { a } from '@bluedynamics/plone-glossary-core//react';",
  ],
  ['volto/x.ts', "export { a } from '../../../plone-glossary-core/react';"],
  ['volto/x.ts', "import { a } from '../../package.json';"],
  [
    'volto/x.ts',
    "import { a } from '/abs/packages/plone-glossary-core/react';",
  ],
  ['index.ts', "import { a } from '../vitest.setup.mjs';"],
  ['volto/views/x.tsx', "import { a } from '../../../package.json';"],
  [
    'volto/views/x.tsx',
    "import { a } from './../../../../plone-glossary-core/react';",
  ],
];

// Imports that stay inside the boundary.
const allowed: [string, string][] = [
  ['volto/x.ts', "import { a } from '@bluedynamics/plone-glossary-core/core';"],
  [
    'volto/x.ts',
    "import { a } from '@bluedynamics/plone-glossary-core/react';",
  ],
  [
    'volto/x.ts',
    "import '@bluedynamics/plone-glossary-core/styles/glossary.css';",
  ],
  // A dynamic import of an entry point is allowed: the boundary names the
  // package's entry points, not the syntax of the import.
  [
    'volto/x.ts',
    "const a = import('@bluedynamics/plone-glossary-core/react');",
  ],
  ['volto/x.ts', "import { a } from '../settings';"],
  ['volto/x.ts', "import config from '@plone/volto/registry';"],
  ['volto/x.ts', "import { a } from '..';"],
  ['index.ts', "import { a } from './volto/settings';"],
  ['volto/views/x.tsx', "import { a } from '../../index';"],
  ['volto/views/x.tsx', "import { a } from '../messages';"],
];

it.each([
  ...leaving.map(([file, code]): [string, string, number] => [file, code, 1]),
  ...allowed.map(([file, code]): [string, string, number] => [file, code, 0]),
  // Test files are exempt.
  [
    'volto/x.test.tsx',
    "import { a } from '@bluedynamics/plone-glossary-core/react/test-utils';",
    0,
  ],
  ['volto/x.test.tsx', "import { a } from '../../../../volto/demo/src/a';", 0],
])('%s: %s -> %i boundary violations', async (file, code, expected) => {
  expect(await lint(file, code)).toBe(expected);
});

// An independent check of the same rule: the imports of the adapter's source
// files, resolved, not matched as written.

const isTestFile = (file: string) =>
  /\.test\.tsx?$/.test(file) || path.basename(file) === 'test-utils.ts';

/** The non-test source files below `dir`. */
function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => path.join(dir, name))
    .filter((file) => /\.(js|jsx|ts|tsx)$/.test(file) && !isTestFile(file));
}

const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

/**
 * The specifiers of the imports, re-exports, dynamic imports and requires in
 * `code` of the file `file` that cross the adapter's boundary.
 */
function leavingImports(file: string, code: string): string[] {
  const { importedFiles } = ts.preProcessFile(code, true, true);
  return importedFiles
    .map(({ fileName }) => fileName)
    .filter((specifier) => {
      if (!specifier.startsWith('.') && !path.isAbsolute(specifier)) {
        return (
          packageOf(specifier) === CORE_PACKAGE &&
          !CORE_ENTRY_POINTS.includes(specifier)
        );
      }
      const target = path.resolve(path.dirname(file), specifier);
      return !(target === srcRoot || target.startsWith(srcRoot + path.sep));
    });
}

describe('the source of the adapter', () => {
  it('imports the core package only through its entry points and stays in src', () => {
    const files = sourceFiles(srcRoot);
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      leavingImports(file, fs.readFileSync(file, 'utf8')).map(
        (specifier) => `${path.relative(srcRoot, file)}: ${specifier}`,
      ),
    );
    expect(found).toEqual([]);
  });
});

describe('the independent check', () => {
  it.each(leaving)('%s: %s crosses the boundary', (file, code) => {
    expect(leavingImports(path.join(srcRoot, file), code)).toHaveLength(1);
  });

  it.each(allowed)('%s: %s stays inside', (file, code) => {
    expect(leavingImports(path.join(srcRoot, file), code)).toEqual([]);
  });

  it('finds type imports, dynamic imports and requires', () => {
    const code = [
      "import type { A } from '../../../plone-glossary-core/react';",
      "const b = import('@bluedynamics/plone-glossary-core');",
      "const c = require('../../x');",
    ].join('\n');
    expect(leavingImports(path.join(srcRoot, 'volto/x.ts'), code)).toEqual([
      '../../../plone-glossary-core/react',
      '@bluedynamics/plone-glossary-core',
      '../../x',
    ]);
  });
});

describe("the root configuration's rules for the core package", () => {
  // The layer rules of the core package live in the core's own module, and
  // the root configuration uses them. Both sides go through ESLint's own
  // merging: the options that the root configuration calculates for a file of
  // the core must be those of the module alone, so that the core's own
  // layers.test.ts, which lints with the module, tests what this repository
  // enforces.
  const repositoryRoot = path.resolve(srcRoot, '../../..');
  const corePrefix = 'packages/plone-glossary-core/';
  // ESLint 8 takes legacy options, which the types of @types/eslint 9 give
  // to another class.
  const legacyOptions: ESLint.LegacyOptions = {
    useEslintrc: false,
    cwd: repositoryRoot,
    overrideConfig: { overrides: coreLayerOverrides(corePrefix) },
  };
  const moduleOnly = new ESLint(legacyOptions as ESLint.Options);
  const layerOptions = (config: { rules?: Record<string, unknown> }) =>
    ['no-restricted-imports', 'no-restricted-syntax'].map(
      (rule) => config.rules?.[rule],
    );

  it.each(['core/x.ts', 'react/x.tsx', 'x.ts', 'other/x.ts'])(
    '%s: the options are those of the core package module',
    async (file) => {
      const filePath = path.join(repositoryRoot, corePrefix, file);
      const fromRoot = await eslint.calculateConfigForFile(filePath);
      const fromModule = await moduleOnly.calculateConfigForFile(filePath);
      expect(layerOptions(fromModule).every((o) => o !== undefined)).toBe(true);
      expect(layerOptions(fromRoot)).toEqual(layerOptions(fromModule));
    },
  );
});
