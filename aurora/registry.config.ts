import { addons as auroraAddons, theme } from '@plone/aurora/registry.config';

// The add-ons of Plone Aurora, then the glossary's Aurora adapter, which
// registers the core package through its own `addons`, and last the app's
// own default add-on with the app's settings.
const addons = [
  ...auroraAddons,
  '@bluedynamics/plone-glossary-aurora',
  '@bluedynamics/plone-glossary-aurora-app-policy',
];

export { addons, theme };
