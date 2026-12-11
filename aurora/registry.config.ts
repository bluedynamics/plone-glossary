import { addons as auroraAddons, theme } from '@plone/aurora/registry.config';

// The add-ons of Plone Aurora, then the glossary's Aurora adapter, which
// registers the core package through its own `addons`.
const addons = [...auroraAddons, '@bluedynamics/plone-glossary-aurora'];

export { addons, theme };
