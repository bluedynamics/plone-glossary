import type { ComponentType } from 'react';
import type { ConfigType } from '@plone/registry';
import MarkedTrigger from './MarkedTrigger';

export default function applyConfig(config: ConfigType) {
  // Volto's registry types its components without props.
  config.registerComponent({
    name: 'GlossaryTrigger',
    component: MarkedTrigger as ComponentType,
  });
  return config;
}
