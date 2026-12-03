# Changelog

<!-- You should *NOT* be adding new change log entries to this file.
     You should create a file in the news directory instead.
     For helpful instructions, please see:
     https://6.docs.plone.org/contributing/index.html#contributing-change-log-label
-->

<!-- towncrier release notes start -->

## 1.0.0-alpha.2 (2026-12-03)


### Bugfix

- A term or a variant longer than 100 characters gets no tooltip.
  Long terms that begin alike made preparing the tooltips and marking every page slow.
  The glossary view and the term view still show such terms.
  The limit does not make every glossary fast: many shorter terms that begin with the same words can still slow down the pages of their navigation root. [#4](https://github.com/bluedynamics/plone-glossary/issues/4)
- A definition can no longer cover or shift the page around it.
  In the popover, the glossary view, and the term view, positioned and fixed elements of a definition stay inside its container, and nothing of it shows outside.
  A definition is made to fit the width of its container and never scrolls sideways: images shrink, and long words, table cells and preformatted lines wrap.
  Content that cannot shrink, such as a table of many columns or an element whose inline style keeps it wide, is cut off at the container's edge and cannot be reached there.
  A definition with an image named `body` no longer breaks the page when its popover opens. [#4](https://github.com/bluedynamics/plone-glossary/issues/4)
- After a login as another person in another tab of the same browser, the tooltips of the first person go away at the next change of Volto's store in this tab, at the latest at the next navigation, and the terms of the new person are requested.
  The package now takes the logged-in person from Volto's cookie `auth_token`, whose token Volto sends with every request, and from Volto's store only without that cookie.
  Before, the terms that only the first person may see stayed on the page for the new person. [#4](https://github.com/bluedynamics/plone-glossary/issues/4)
- The popover keeps its width in a page that is scrolled sideways, as a narrow window or a high zoom level can make it.
  It used to shrink to the space right of its position, down to a few words per line. [#4](https://github.com/bluedynamics/plone-glossary/issues/4)
- The link "Back to glossary" in the term view has the size of the text around it; it was almost as large as a heading. [#5](https://github.com/bluedynamics/plone-glossary/issues/5)


### Internal

- The package no longer ships the message catalogs `es` and `pt_BR`.
  Spanish and Portuguese (Brazil) had no translations: every message in them was empty, and readers in these languages saw the English texts, as they still do.
  The package has its texts in English and German. [#5](https://github.com/bluedynamics/plone-glossary/issues/5)
- Releases are published from GitHub Actions through npm's trusted publishing, with provenance: a workflow stages each version, and a maintainer approves it on npmjs.com with a second factor.
  Until version 1.0.0, prereleases are published under the dist-tag `latest`, so a plain `pnpm add @bluedynamics/plone-glossary` installs the newest prerelease.
  [Install the package](https://bluedynamics.github.io/plone-glossary/how-to-guides/install.html#install-add) shows how to update to it with `@latest`. [#7](https://github.com/bluedynamics/plone-glossary/issues/7)
- Every workflow now pins its actions and the workflows of plone/meta to commits, as the release workflow already did, and Dependabot keeps these pins current. [#7](https://github.com/bluedynamics/plone-glossary/issues/7)
- The checks that a maintainer runs before approving a staged version are one command, `scripts/release/verify-staged.mjs`, run from a clone at the commit of the previous release. It takes that commit from npm's provenance, requires the tag under review to point to the commit that `make release` tagged, reads the staged tarball first, and then packs that commit in a checkout of its own, as the release workflow does, unless what decides the pack's code changed since the previous release. The release workflow, the command, and the manual fallback pack with one script, `scripts/release/pack.mjs`, which copies `README.md` and `LICENSE` itself and starts corepack and pnpm in the root, with the root as pnpm's workspace root, without scripts and without a pnpmfile, so that no code of the commit or of a dependency runs in the pack and no file further down chooses the tools. The command starts every program with a `PATH` without relative entries and git without the user's and the system's configuration, and lists every file that changed since the previous release. The workflow, the command, and the checklist by hand refuse a released commit whose tree holds anything but regular files and folders, before anything reads it, and fetch Volto only from its own repository, at the tag that `mrs.developer.json` names, which they read as JSON. The release workflow and the command start corepack without a project's `.corepack.env` and with a new home, and `packageManager` pins pnpm by the hash of its tarball. The command only reads, and it approves, rejects, and publishes nothing. [#7](https://github.com/bluedynamics/plone-glossary/issues/7)


### Documentation

- The documentation has five new how-to guides: [Replace or wrap the trigger](https://bluedynamics.github.io/plone-glossary/how-to-guides/replace-or-wrap-the-trigger.html), [Style the tooltips](https://bluedynamics.github.io/plone-glossary/how-to-guides/style-the-tooltips.html) with a dark theme and its computed contrast, [Find out why a term has no tooltip](https://bluedynamics.github.io/plone-glossary/how-to-guides/troubleshoot-a-missing-tooltip.html), [Choose where tooltips appear](https://bluedynamics.github.io/plone-glossary/how-to-guides/choose-where-tooltips-appear.html), and, for editors, [Write a glossary that helps readers](https://bluedynamics.github.io/plone-glossary/how-to-guides/write-a-glossary.html).
  The landing page says what the tooltips cost and where to start, and links to the changelog.
  [Known limits](https://bluedynamics.github.io/plone-glossary/reference/known-limits.html) groups the limits by their source and adds the missing ones: no tooltips inside links, tooltips need JavaScript, the download of the terms, and what the backend's HTML filter lets through in definitions.
  The install guide, the migration guide, and [Compatibility](https://bluedynamics.github.io/plone-glossary/reference/compatibility.html) name the backend's preconditions: `collective.glossary` 3.0.2 or a later version 3, and why older versions do not work, `horse-with-no-namespace` on Plone 6.2, and its caching with `plone.app.caching`. [#2](https://github.com/bluedynamics/plone-glossary/issues/2)
- The install guide, the migration guide, and [Compatibility](https://bluedynamics.github.io/plone-glossary/reference/compatibility.html#compatibility-caching) recommend `collective.glossary` 3.2.0 or later with `plone.app.caching`: version 3.1.0 also lets caches keep the answers to logged-in requests.
  Version 3.2.0 keeps these answers private and purges changed terms from a caching proxy; [Known limits](https://bluedynamics.github.io/plone-glossary/reference/known-limits.html#limits-caches) says what remains.
  The tutorial and the acceptance tests use version 3.2.0. 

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
