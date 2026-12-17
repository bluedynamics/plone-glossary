import type { ConfigType } from '@plone/registry';
import GlossaryTermsLoader from './components/GlossaryTermsLoader';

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
  // The data of a glossary's list view, which the view requests after a
  // navigation and for "Try again".
  config.registerRoute({
    type: 'prefix',
    path: '@glossary-terms',
    children: [
      {
        type: 'route',
        path: '*',
        file: '@bluedynamics/plone-glossary-aurora/routes/glossaryTerms.ts',
      },
    ],
  });
  // The loader of the terms, in the slot above the content of the public
  // pages: the CMS UI does not render it, so it loads no terms there.
  config.registerSlotComponent({
    slot: 'aboveContent',
    name: 'glossary-terms-loader',
    component: GlossaryTermsLoader,
  });
  return config;
}
