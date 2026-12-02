# Changelog

<!-- You should *NOT* be adding new change log entries to this file.
     You should create a file in the news directory instead.
     For helpful instructions, please see:
     https://6.docs.plone.org/contributing/index.html#contributing-change-log-label
-->

<!-- towncrier release notes start -->

## 1.0.0-alpha.0 (2026-12-02)


### Breaking

- `@bluedynamics/plone-glossary` is a new start under a new name.
  It is a rebuild of `@rohberg/volto-slate-glossary` and has no backward compatibility with it.
  Imports, settings, and the markup of the tooltips change.
  [Migrate from `volto-slate-glossary`](https://bluedynamics.github.io/plone-glossary/how-to-guides/migrate-from-volto-slate-glossary.html) describes the steps. 


### Feature

- First release for Volto 19 from version 19.5.1 on, with `collective.glossary` 3.x in the backend.
  The package shows glossary terms as tooltips in the Slate text of your pages, on the routes that `tooltipRoutes` selects.
  `GlossaryText` adds tooltips to any other text, and the optional block views add them to the title and description blocks.
  Readers open a tooltip with the mouse, by touch, or with the keyboard.
  The package also provides the views for a glossary and for a single term.
  The [documentation](https://bluedynamics.github.io/plone-glossary/) describes the settings, the components, and the known limits.
