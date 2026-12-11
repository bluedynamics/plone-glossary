const path = require('path');

// The preset and the plugin, resolved from the Volto app in volto/: pnpm
// hoists them into volto/node_modules, which is not above this folder.
const fromVoltoApp = (name) =>
  require.resolve(name, { paths: [path.join(__dirname, '../../volto')] });

module.exports = function (api) {
  api.cache(true);
  const presets = [fromVoltoApp('@plone/babel-preset-razzle')];
  const plugins = [
    [
      // React Intl extractor, required for the whole i18n infrastructure to work
      fromVoltoApp('babel-plugin-react-intl'),
      {
        messagesDir: './build/messages/',
      },
    ],
  ];

  return {
    plugins,
    presets,
  };
};
