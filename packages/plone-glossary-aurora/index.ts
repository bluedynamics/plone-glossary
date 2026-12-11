import type { ConfigType } from '@plone/registry';

// The entry of the Aurora adapter, the configuration of the add-on. Plone
// Aurora's registry applies it in the server and in the browser; it collects
// the routes from it when the app is built.
export default function applyConfig(config: ConfigType): ConfigType {
  // The terms of a navigation root for the tooltips, in the shape of
  // Aurora's own resource routes below a path, such as `@queryStringOptions`.
  config.registerRoute({
    type: 'prefix',
    path: '@glossary-tooltip-terms',
    children: [
      {
        type: 'route',
        path: '*',
        file: '@bluedynamics/plone-glossary-aurora/routes/tooltipTerms.ts',
      },
    ],
  });
  return config;
}
