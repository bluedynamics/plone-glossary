---
myst:
  html_meta:
    "description": "The reference describes plone-glossary as facts that you look up while you work."
    "property=og:description": "The reference describes plone-glossary as facts that you look up while you work."
    "property=og:title": "Reference"
---

# Reference

The reference describes the package as facts that you look up while you work.

- {doc}`settings` lists the settings, the `data-glossary` attribute, the optional block views, and the names of the old add-on.
- {doc}`components` describes the public API, the components, the markup, the CSS classes, and the custom properties.
  It also says {ref}`when the package requests the terms <components-requests>`.
- {doc}`matching-rules` lists the rules by which the package finds terms in a text.
- {doc}`known-limits` lists the known limits of the package, grouped by their source, and the supported size of a glossary.
- {doc}`compatibility` lists the supported versions of Volto, React, Node.js, TypeScript, and the backend, and the tested browsers.

```{toctree}
:maxdepth: 1
:hidden: true

settings
components
matching-rules
known-limits
compatibility
```
