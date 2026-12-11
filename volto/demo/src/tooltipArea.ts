import type { ConfigType } from '@plone/registry';
import type { GlossarySettings } from '@bluedynamics/plone-glossary';

export default function applyConfig(config: ConfigType) {
  const glossary: Partial<GlossarySettings> = {
    tooltipRootSelector: 'main, #footer',
  };
  config.settings.glossary = Object.assign(
    {},
    config.settings.glossary,
    glossary,
  );
  return config;
}
