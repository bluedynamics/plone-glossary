// The ESLint rules of the core package's layers, shared by the repository's
// root configuration (.eslintrc.js) and the core package's own layers.test.ts,
// so that the tests lint with the same rules without Volto's configuration.
// This file imports nothing, so that it loads anywhere the core is installed.
//
// coreLayerOverrides(prefix) returns the overrides; their `files` patterns
// lie below `prefix`, the core package's folder as ESLint sees it from its
// working folder: '' for the package itself, 'packages/plone-glossary-core/'
// for the repository's root configuration.

const testFiles = ['**/*.test.ts', '**/*.test.tsx', '**/test-utils.ts'];

// Layer rule of the core package: core -> nothing, react -> core. The Volto
// adapter imports the core package by its name, see its boundary below.
// The patterns are gitignore patterns, tested against the import's specifier
// as written. They assume that the files of a layer lie directly in its
// folder, as they do; the core package's layers.test.ts checks the resolved
// imports of the source on its own.
// - The first group matches every bare specifier (and, via its parent
//   directory, every subpath) and every absolute one ('/'); the negations
//   let relative specifiers and the allowed packages through.
// - The other groups catch relative specifiers that leave the layer: a '..'
//   segment, except '../core' for react, and a doubled slash.
// - `paths` catches the two specifiers that name the parent folder itself
//   and that no gitignore pattern can tell from that folder's subpaths.
const bareSpecifiers = (allowed) => [
  '/*',
  '!/.',
  '!/..',
  ...allowed.map((name) => `!/${name}`),
  '/',
];
const layerRule = (message, groups, paths = []) => [
  'error',
  {
    paths: paths.map((name) => ({ name, message })),
    patterns: groups.map((group) => ({ group, message })),
  },
];
// no-restricted-imports sees import and export declarations only. core and
// react therefore import statically only: dynamic imports, require() and
// TypeScript's import forms are rejected whatever they import. The override
// replaces the rule's options, so the restriction of Volto's configuration
// for these files, `WithStatement`, is repeated.
const staticImportsOnly = (layer) => {
  const message = `The ${layer} layer imports statically only, with import declarations that the layer rule checks.`;
  return [
    'error',
    'WithStatement',
    { selector: 'ImportExpression', message },
    { selector: "CallExpression[callee.name='require']", message },
    { selector: 'TSImportEqualsDeclaration', message },
    { selector: 'TSImportType', message },
  ];
};

const coreLayerOverrides = (prefix) => [
  // Every other source file of the core package falls under one of the two
  // overrides below, so that a new file or folder gets a rule at once. They
  // come first: the overrides for core/ and react/ that follow replace
  // these rules' options for their own files.
  // - Root files (the entry): no package at all, and of the relative
  //   specifiers only './core' and './react' with what lies below them.
  // - Any other folder: no package, and nothing that leaves the folder, so
  //   that adding a folder forces a decision about its rule.
  {
    // A pattern without a slash matches the base name in any folder, so the
    // package's own folder is spelled './' here.
    files: [`${prefix || './'}*.{ts,tsx}`],
    excludedFiles: testFiles.map((f) => `${prefix}${f}`),
    rules: {
      'no-restricted-imports': layerRule(
        'The entry of the core package imports only ./core and ./react.',
        [
          bareSpecifiers([]),
          ['..', '**//'],
          ['./*', '!./core', '!./react'],
        ],
        ['..', '../'],
      ),
      'no-restricted-syntax': staticImportsOnly('entry'),
    },
  },
  {
    files: [`${prefix}*/**/*.{ts,tsx}`],
    excludedFiles: [
      `${prefix}core/**`,
      `${prefix}react/**`,
      ...testFiles.map((f) => `${prefix}*/${f}`),
    ],
    rules: {
      'no-restricted-imports': layerRule(
        'A folder of the core package other than core and react imports only inside itself, and no package.',
        [bareSpecifiers([]), ['..', '**//']],
        ['..', '../'],
      ),
      'no-restricted-syntax': staticImportsOnly('folder'),
    },
  },
  {
    files: [`${prefix}core/**/*.{ts,tsx}`],
    excludedFiles: testFiles.map((f) => `${prefix}core/${f}`),
    rules: {
      'no-restricted-imports': layerRule(
        'The core layer imports only relatively inside core.',
        [bareSpecifiers([]), ['..', '**//']],
      ),
      'no-restricted-syntax': staticImportsOnly('core'),
    },
  },
  {
    files: [`${prefix}react/**/*.{ts,tsx}`],
    excludedFiles: testFiles.map((f) => `${prefix}react/${f}`),
    rules: {
      'no-restricted-imports': layerRule(
        'The react layer imports only core, react, react-dom, react-aria-components and react-aria.',
        [
          bareSpecifiers([
            'react',
            'react-dom',
            'react-aria-components',
            'react-aria',
          ]),
          ['/../*', '!/../core'],
          ['**/*/..', '**//'],
        ],
        ['..', '../'],
      ),
      'no-restricted-syntax': staticImportsOnly('react'),
    },
  },
];

module.exports = { coreLayerOverrides };
