import type { ConfigType } from '@plone/registry';

// The entry of the Aurora adapter, the configuration of the add-on. Plone
// Aurora's registry applies it in the server and in the browser; the
// registrations of the glossary follow.
export default function applyConfig(config: ConfigType): ConfigType {
  return config;
}
