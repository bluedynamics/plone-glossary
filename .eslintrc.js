const path = require('path');

// The Volto development app in volto/ has the installation and the Volto
// checkout; the repository's root has neither. Modules are resolved from
// the app, and the Volto checkout is volto/core, nothing else.
const voltoApp = path.join(__dirname, 'volto');
const coreLocation = path.join(voltoApp, 'core');
const { AddonRegistry } = require(
  require.resolve('@plone/registry/addon-registry', { paths: [voltoApp] }),
);

const { registry } = AddonRegistry.init(`${coreLocation}/packages/volto`);

// Extends ESlint configuration for adding the aliases to `src` directories in Volto addons
const addonAliases = Object.keys(registry.packages).map((o) => [
  o,
  registry.packages[o].modulePath,
]);

const coreDir = 'packages/plone-glossary-core';
const adapterSrcDir = 'packages/plone-glossary/src';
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

// The boundary of the Volto adapter: its source in src/ imports the core
// package only through the entry points `/core`, `/react`, and
// `/styles/glossary.css`, and nothing outside src/ by a relative path.
// - The first group forbids every subpath of the core package but the entry
//   points. `paths` forbids the package's name itself, also with a trailing
//   slash, and its folder `styles`, which no gitignore pattern can tell from
//   their subpaths.
// - The second group depends on how deep the file lies below src/: leaving
//   src/ takes one leading '..' more than that depth. Each depth has an
//   override of its own; the last one also covers every deeper file, where
//   it reports too much rather than too little. The group also catches an
//   absolute specifier and a doubled slash. A '.' or '..' further inside a
//   specifier escapes it.
// - import/no-relative-packages resolves relative specifiers and reports
//   each one that reaches another package, such as the core, whatever its
//   spelling.
// packages/plone-glossary/src/layers.test.ts checks the resolved imports of
// the adapter's source on its own.
const corePackage = '@bluedynamics/plone-glossary-core';
// src/, src/volto/, and src/volto/views/ with every deeper folder.
const adapterDepths = 3;
const adapterBoundary = (depth) => {
  const coreMessage = `The adapter imports the core package only as ${corePackage}/core, ${corePackage}/react, and ${corePackage}/styles/glossary.css.`;
  const srcMessage =
    "The adapter's source imports nothing outside src/ by a relative or absolute path.";
  return [
    'error',
    {
      paths: [corePackage, `${corePackage}/`, `${corePackage}/styles`].map(
        (name) => ({ name, message: coreMessage }),
      ),
      patterns: [
        {
          group: [
            `${corePackage}/*`,
            `!${corePackage}/core`,
            `!${corePackage}/react`,
            `!${corePackage}/styles`,
            `${corePackage}/core/*`,
            `${corePackage}/react/*`,
            `${corePackage}/styles/*`,
            `!${corePackage}/styles/glossary.css`,
          ],
          message: coreMessage,
        },
        {
          group: [`/${Array(depth + 1).fill('..').join('/')}`, '/', '**//'],
          message: srcMessage,
        },
      ],
    },
  ];
};

module.exports = {
  extends: `${coreLocation}/packages/volto/.eslintrc`,
  // The coverage reports that the unit tests write into a package's folder.
  // ESLint's own pattern for node_modules is anchored at its working folder,
  // volto/; beside a pattern anchored here it covers volto/ only, so
  // node_modules is named here too, for the folders of the packages.
  ignorePatterns: ['**/node_modules/', 'packages/*/coverage/'],
  rules: {
    'import/no-unresolved': 1,
  },
  overrides: [
    // Every other source file of the core package falls under one of the two
    // overrides below, so that a new file or folder gets a rule at once. They
    // come first: the overrides for core/ and react/ that follow replace
    // these rules' options for their own files.
    // - Root files (the entry): no package at all, and of the relative
    //   specifiers only './core' and './react' with what lies below them.
    // - Any other folder: no package, and nothing that leaves the folder, so
    //   that adding a folder forces a decision about its rule.
    {
      files: [`${coreDir}/*.{ts,tsx}`],
      excludedFiles: testFiles.map((f) => `${coreDir}/${f}`),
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
      files: [`${coreDir}/*/**/*.{ts,tsx}`],
      excludedFiles: [
        `${coreDir}/core/**`,
        `${coreDir}/react/**`,
        ...testFiles.map((f) => `${coreDir}/*/${f}`),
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
      files: [`${coreDir}/core/**/*.{ts,tsx}`],
      excludedFiles: testFiles.map((f) => `${coreDir}/core/${f}`),
      rules: {
        'no-restricted-imports': layerRule(
          'The core layer imports only relatively inside core.',
          [bareSpecifiers([]), ['..', '**//']],
        ),
        'no-restricted-syntax': staticImportsOnly('core'),
      },
    },
    {
      files: [`${coreDir}/react/**/*.{ts,tsx}`],
      excludedFiles: testFiles.map((f) => `${coreDir}/react/${f}`),
      rules: {
        'no-restricted-imports': layerRule(
          'The react layer imports only core, react, react-dom and react-aria-components.',
          [
            bareSpecifiers(['react', 'react-dom', 'react-aria-components']),
            ['/../*', '!/../core'],
            ['**/*/..', '**//'],
          ],
          ['..', '../'],
        ),
        'no-restricted-syntax': staticImportsOnly('react'),
      },
    },
    ...Array.from({ length: adapterDepths }, (_, depth) => {
      const deepest = depth === adapterDepths - 1;
      return {
        files: [
          `${adapterSrcDir}/${'*/'.repeat(depth)}${deepest ? '**/' : ''}*.{js,jsx,ts,tsx}`,
        ],
        excludedFiles: testFiles.map((f) => `${adapterSrcDir}/${f}`),
        rules: {
          'no-restricted-imports': adapterBoundary(depth),
          'import/no-relative-packages': 'error',
        },
      };
    }),
    {
      // Command line scripts report on the console.
      files: ['scripts/**/*.mjs'],
      rules: {
        'no-console': 'off',
      },
    },
  ],
  settings: {
    // Volto's configuration detects the version, but eslint runs from the
    // app's folder volto/, where react is not installed.
    react: { version: '18.2' },
    'import/resolver': {
      alias: {
        map: [
          ['@plone/volto', `${coreLocation}/packages/volto/src`],
          ['@plone/volto-slate', `${coreLocation}/packages/volto-slate/src`],
          ['@plone/registry', `${coreLocation}/packages/registry/src`],
          [
            '@bluedynamics/plone-glossary',
            path.join(__dirname, 'packages/plone-glossary/src'),
          ],
          ...addonAliases,
        ],
        extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'],
      },
    },
  },
};
