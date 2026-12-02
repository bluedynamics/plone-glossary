# Changelog

<!-- You should *NOT* be adding new change log entries to this file.
     You should create a file in the news directory instead.
     For helpful instructions, please see:
     https://6.docs.plone.org/contributing/index.html#contributing-change-log-label
-->

<!-- towncrier release notes start -->

## 1.0.0-alpha.1 (2026-12-02)


### Breaking

- Every string that `GlossaryText` renders sits in one wrapper, `<span class="glossary-text">`, on the server and in the browser: in Slate text, in the optional block views, and in your own views.
  An empty string gets the empty wrapper, and so do `null`, `undefined`, `true`, and `false`.
  An element that holds such a text is therefore no longer `:empty`.
  If styles of your project select the text as direct children of its element, or rely on `:empty`, adapt their selectors to the wrapper.
  Apply a script that rewrites text, such as one that truncates it, to the element that holds the text, never to the wrapper or its content.
  [Components and markup](https://bluedynamics.github.io/plone-glossary/reference/components.html#components-text) describes the wrapper. 


### Bugfix

- A script that replaces the content of the element around a text, such as `shave`, which truncates text, no longer makes React fail and Volto show an error when the glossary terms arrive.
  The text that such a script writes has no tooltips.
  [Known limits](https://bluedynamics.github.io/plone-glossary/reference/known-limits.html#limits-rewritten-text) describes the cases that remain. 
- The TypeScript source of the package also type-checks under the compiler options `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `noPropertyAccessFromIndexSignature`.
  A project whose compiler uses them no longer gets errors in the files of the package.
  The package's own type check runs with these options, see [Compatibility](https://bluedynamics.github.io/plone-glossary/reference/compatibility.html#compatibility-typescript). 


### Documentation

- The documentation takes in what two checks of the first alpha found, one in a new Cookieplone project and one in a project that used the old add-on.
  The tutorial names the answer to Cookieplone's question "Volto Version", binds Plone and Volto to `127.0.0.1`, and describes the login button and what the focus passes on its way to the term.
  The install guide names the folder of the command for both kinds of Cookieplone projects and says how to update a prerelease.
  The migration guide asks where a text renders before you replace a call, and covers the configuration and mocks of your tests, the peer warnings, copied block views, accordions, and a review of terms and variants.
  The reference adds the wrapper of the text, text that another script rewrites, carousels, terms inside plain-text addresses, and the versions of `collective.glossary` that were checked. 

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
