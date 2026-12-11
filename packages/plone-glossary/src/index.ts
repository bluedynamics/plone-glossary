import type { ComponentType } from 'react';
import type { ConfigType } from '@plone/registry';
import { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
import { glossaryTerms, glossaryTooltipTerms } from './volto/reducers';
import { withDefaults } from './volto/settings';
import GlossaryTermsLoader from './volto/GlossaryTermsLoader';
import { installSlateLeaf } from './volto/slate';
import { glossaryAsyncPropsExtender } from './volto/ssr';
import GlossaryView from './volto/views/GlossaryView';
import TermView from './volto/views/TermView';
import '@bluedynamics/plone-glossary-core/styles/glossary.css';

function applyConfig(config: ConfigType) {
  config.addonReducers = {
    ...config.addonReducers,
    glossaryTooltipTerms,
    glossaryTerms,
  };
  config.settings['glossary'] = withDefaults(config.settings['glossary']);
  installSlateLeaf(config);
  // Applied twice, the configuration still holds one loader and one
  // extender, so the terms are requested once.
  const appExtras = config.settings.appExtras ?? [];
  if (!appExtras.some((extra) => extra.component === GlossaryTermsLoader)) {
    config.settings.appExtras = [
      ...appExtras,
      // Volto types the components of its configuration without props, and
      // a component with required props is not assignable to that type
      // under `strict`. Volto passes the props at runtime, each cast to
      // `ComponentType` here changes nothing there. Volto spreads `props`
      // into the loader's props, the empty object adds none.
      {
        match: '',
        component: GlossaryTermsLoader as ComponentType,
        props: {},
      },
    ];
  }
  const extenders = config.settings.asyncPropsExtenders ?? [];
  if (!extenders.includes(glossaryAsyncPropsExtender)) {
    config.settings.asyncPropsExtenders = [
      ...extenders,
      glossaryAsyncPropsExtender,
    ];
  }
  // Typed without props by Volto, see the loader above.
  config.views.contentTypesViews = {
    ...config.views.contentTypesViews,
    Glossary: GlossaryView as ComponentType,
    Term: TermView as ComponentType,
  };
  config.registerComponent({
    name: 'GlossaryTrigger',
    // Typed without props by the registry, see the loader above.
    component: GlossaryTrigger as ComponentType,
  });
  return config;
}

export default applyConfig;
export { default as GlossaryText } from './volto/GlossaryText';
export type { GlossaryTextProps } from './volto/GlossaryText';
export { titleBlock, descriptionBlock } from './volto/blocks';
// For a project that replaces the registered trigger or wraps this one.
export { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
export type { GlossaryTriggerProps } from '@bluedynamics/plone-glossary-core/react';
// For a project that types its `config.settings.glossary`.
export type { GlossarySettings, TooltipRoute } from './volto/settings';
