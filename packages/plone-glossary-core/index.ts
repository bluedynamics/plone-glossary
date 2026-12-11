// The entry of the core package. A frontend registers the package as an
// add-on, so that it transpiles its TypeScript source; its configuration
// stays as it is. The code is imported through the entry points
// `@bluedynamics/plone-glossary-core/core`, `/react`, and
// `/styles/glossary.css`.
export default function applyConfig<C>(config: C): C {
  return config;
}
