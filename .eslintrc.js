const fs = require('fs');
const projectRootPath = __dirname;
const { AddonRegistry } = require('@plone/registry/addon-registry');

let coreLocation;
if (fs.existsSync(`${projectRootPath}/core`))
  coreLocation = `${projectRootPath}/core`;
else if (fs.existsSync(`${projectRootPath}/../../core`))
  coreLocation = `${projectRootPath}/../../core`;

const { registry } = AddonRegistry.init(`${coreLocation}/packages/volto`);

// Extends ESlint configuration for adding the aliases to `src` directories in Volto addons
const addonAliases = Object.keys(registry.packages).map((o) => [
  o,
  registry.packages[o].modulePath,
]);

const srcDir = 'packages/plone-glossary/src';
const testFiles = ['**/*.test.ts', '**/*.test.tsx', '**/test-utils.ts'];

// Layer rule: core -> nothing, react -> core, volto -> everything.
// The patterns are gitignore patterns, tested against the import's specifier
// as written. They assume that the files of a layer lie directly in its
// folder, as they do; src/layers.test.ts checks the resolved imports of the
// source on its own.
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

module.exports = {
  extends: `${coreLocation}/packages/volto/.eslintrc`,
  rules: {
    'import/no-unresolved': 1,
  },
  overrides: [
    {
      files: [`${srcDir}/core/**/*.{ts,tsx}`],
      excludedFiles: testFiles.map((f) => `${srcDir}/core/${f}`),
      rules: {
        'no-restricted-imports': layerRule(
          'The core layer imports only relatively inside core.',
          [bareSpecifiers([]), ['..', '**//']],
        ),
      },
    },
    {
      files: [`${srcDir}/react/**/*.{ts,tsx}`],
      excludedFiles: testFiles.map((f) => `${srcDir}/react/${f}`),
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
      },
    },
  ],
  settings: {
    // Volto's configuration detects the version, but eslint runs from the
    // repository root, where react is not installed.
    react: { version: '18.2' },
    'import/resolver': {
      alias: {
        map: [
          ['@plone/volto', `${coreLocation}/packages/volto/src`],
          ['@plone/volto-slate', `${coreLocation}/packages/volto-slate/src`],
          ['@plone/registry', `${coreLocation}/packages/registry/src`],
          [
            '@bluedynamics/plone-glossary',
            './packages/plone-glossary/src',
          ],
          ...addonAliases,
        ],
        extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'],
      },
    },
  },
};
