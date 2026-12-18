# AGENTS.md

Rules for AI coding agents working in this repository.
People are welcome to read them too, they describe how the project is developed.
An instruction from the maintainer in your session takes precedence over this file.

## The project

`@bluedynamics/plone-glossary` provides glossary tooltips and glossary views for Plone.
Version 1 targets Volto 19, from 19.5.1 on.
The backend is `collective.glossary` 3.0.2 or a later version 3, with its endpoints `@tooltip_terms` and `@glossary_terms`.
The compatibility page of the documentation says why no earlier version works.
The package is a standalone rebuild of `rohberg/volto-slate-glossary`, and it owes that add-on no backward compatibility.
Support for Plone's next frontend is planned for version 2, so nothing in version 1 may block it.

## Priorities

When goals conflict, the earlier one wins.

1. **Accessibility is a hard goal.** The yardstick is WCAG 2.2 AA. No function is reachable with the mouse only. An axe violation fails the tests. Do not build or recommend a variant that gives up accessibility for convenience or for parity with the old add-on.
2. **The page never breaks.** A faulty term, malformed backend data, or a failed request leaves the page readable and without tooltips at worst.
3. **Architecture and sustainability come before speed.** Take the time to do it properly.
4. **Few dependencies.** See the dependency rules below.

## Repository layout

| Path | Content |
| --- | --- |
| `packages/plone-glossary-core/` | The core package `@bluedynamics/plone-glossary-core`, shipped as TypeScript source without a build: the layers `core/` and `react/` (the matcher, the reading of the backend's answers, the session decision, the reading of a login token's user id, the parameter that lets the requests of a logged-in reader bypass caches, the settings' rules, and the matcher cache in `core/`; the activation registry, trigger, popover, localized text, and glossary list view in `react/`), `styles/glossary.css`, and `index.ts`, whose `applyConfig` changes nothing, so that a frontend registers the package as an add-on and transpiles it. Its `files` field limits what is published to these, without tests. Its tests, `layers.test.ts` included, run without Volto, with the development dependencies of its own `package.json`; `layers.test.ts` lints with the layer rules in `eslint-layers.cjs`, which the repository's `.eslintrc.js` uses too |
| `packages/plone-glossary/` | The Volto adapter `@bluedynamics/plone-glossary`: `src/`, `locales/`, `news/`. It depends on the core package and lists it in `addons`, so that Volto transpiles the core's source. Its `files` field limits what is published to the source without tests, the locales, and `CHANGELOG.md`. Packing copies `README.md` and `LICENSE` from the root |
| `packages/plone-glossary-aurora/` | The Aurora adapter `@bluedynamics/plone-glossary-aurora`, shipped as TypeScript source without a build: `index.ts`, whose `applyConfig` is the add-on's configuration for Plone Aurora's registry and registers the resource routes `@glossary-tooltip-terms` and `@glossary-terms`, the loader of the terms in the slot `aboveContent`, and the glossary view as the view of the content type `Glossary` in `config.views.contentTypesViews`; `settings.ts`, which reads `config.settings.glossary` with the core's rules and React Router's path patterns; `routes/tooltipTerms.ts`, that route, whose loader requests the tooltip terms of a content path from Plone with the reader's login and answers them with the backend's addresses turned into the app's; `routes/glossaryTerms.ts`, the route `@glossary-terms`, which answers the data of a glossary's list view as JSON with `Cache-Control: private, no-store`; `server/`, the modules that only the server runs (`*.server.ts`: the session of a login token, the content path of the route's splat, the conversion of the backend's addresses, the reason of a failure for the server's log, without the token, and `glossaryView.server.ts`, which loads a glossary's `@glossary_terms` and `@tooltip_terms` and joins them); `components/`, the browser's side: the loader, which requests the route for the page's navigation root and keeps the answer for the tab, what the loader and the leaf read of the page, the Plate leaf, which renders each text run with the core's `LocalizedGlossaryText`, `useRevalidations.ts`, which counts the loads of the page's data without a navigation for both loaders, and the glossary view `GlossaryView.tsx`, which renders the title, the description, and the core's `GlossaryListView` in Aurora's registered `Container`, with the strings of `locales/` through `react-i18next`, and its state in `useGlossaryView.ts`: the data of the root loader after a document request, and the route `@glossary-terms`, requested with `fetch` after a navigation in the app, after a revalidation, when the session marker changes so that the data may not be shown, and for "Try again"; `config/server.ts`, the server's configuration, whose `rootLoaderData` utility adds the session marker `glossarySession` and, on a document request of a Glossary, the utility `glossaryView`'s data to the data of Aurora's root loader; `config/plate-renderer.tsx`, the extension of Aurora's Plate renderer, which puts the glossary's plugin first; and `styles/publicui.css`, which imports the core's stylesheet into the cascade layer `custom` of Aurora's Public UI; and `locales/<lang>/common.json`, the six strings of the glossary view in Aurora's format, which Aurora's registry merges into the app's translations and which `scripts/aurora-locales.mjs` generates from the Volto adapter's po files, with `locales.test.ts` checking their keys. Its `files` field limits what is published to these, without tests. It depends on the core package and lists it in `addons`, so that Aurora's registry bundles the core's source with the app. Its tests, the type check included, run in `aurora/`: `layers.test.ts` checks its imports, and that each relative import of a shipped file names a file that the package publishes, and `peers.test.ts` fails when the Aurora app's lockfile holds more than one copy of a peer of the adapter. Its development dependency `vite` keeps pnpm from resolving the `vite` peer of `@plone/registry` and `@plone/react-router` in the adapter's folder to the older vite of vitest, which made a second copy of both |
| `aurora/` | The Plone Aurora development app, a pnpm workspace of its own: `package.json` with the scripts, the dependencies, and pnpm's override of `@types/react` and `@types/react-dom` to version 19, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, the app's `registry.config.ts`, `vite.config.ts`, `react-router.config.ts`, `tsconfig.json`, and `app/`, as Aurora's own app has them, and the `Makefile` with the targets for the install, lint, the tests, and the acceptance tests. `policy/` is the app's own default add-on, a workspace package that `registry.config.ts` registers last: it sets `config.settings.supportedLanguages` to English and German, so that the acceptance specs can ask for the German interface. The workspace lists `../packages/plone-glossary-core`, `../packages/plone-glossary-aurora`, and `policy` by name. The app pins `@plone/aurora` and lists `@plone/registry`, `@plone/react-router`, `@plone/client`, `@plone/types`, and `platejs` at the versions that `@plone/aurora` resolves, so that pnpm resolves the adapter's peers to the copies that Aurora uses. It does not list the core: Aurora's registry finds an add-on's `addons` from the add-on's own folder. Git ignores what the app generates: `node_modules/`, `.plone/`, `.react-router/`, `build/`, and `public/locales/` |
| `volto/` | The Volto development app, a pnpm workspace of its own: `package.json` with the scripts, the dependencies, and pnpm's settings, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`, `.pnpmfile.cjs`, `mrs.developer.json`, and the `Makefile` with the targets for the install, lint, the tests, and the acceptance tests. The workspace lists Volto's packages, `../packages/plone-glossary-core`, `../packages/plone-glossary`, and `demo` by name, never `../packages/*`, so that a package for another frontend stays out. The app depends on the core package itself: Volto's registry resolves the add-ons that an add-on lists only from the app's folder, and pnpm links a workspace package only into the folders of the packages that depend on it |
| `volto/demo/` | Private demo add-on with the code that the how-to guides show: the quote block and the card, which the development setup registers, and the wrapped trigger, the stylesheet with the dark theme, the component `NoTooltips`, and the setting of `tooltipRootSelector`, which it does not apply. In `make lint`, `scripts/check-guides.mjs` checks each code block of a guide against the file it shows, byte for byte, as a run of lines, or as an excerpt in order, and that each guide has the expected number of code blocks, counted as MyST reads them, 0 for a guide without code. One block shows the add-on list of `volto/volto.config.js`. Change a guide and the demo file together. The acceptance tests and the unit tests `demoCard.test.tsx` and `demoQuote.test.tsx` use it; `cypress/tests/guides.cy.js` registers the wrapped trigger through the demo's test hook and puts the dark theme into the page |
| `volto/core/` | Volto checkout, fetched by `make install` in `volto/`. Not part of the repository, never edit it |
| `volto/volto.config.js` | The add-ons of the development setup: the Volto adapter with its two optional block views, which registers the core package through its `addons`, and the demo |
| `acceptance-backend.mk` | The variables and targets of the acceptance backend (the Docker container with the robot server), which each app's `Makefile` includes, with `acceptance-sample-content`, which adds the sample of `scripts/sample-content.mjs` to the running backend. The app keeps its Cypress browser and specs |
| `cypress/`, `cypress.config.js` | Acceptance tests and their fixture, at the root: the specs of the Volto app in `cypress/tests/`, those of the Aurora app in `cypress/aurora/`, and the support and fixture that both share. Cypress bundles the specs with webpack, which looks for packages only in the folders above a file, so `make install` in `volto/` links `cypress/node_modules` to `volto/node_modules`, and `make install` in `aurora/` to `aurora/node_modules`; git ignores the link |
| `docs/` | Sphinx documentation project, sources in `docs/docs/` |
| `scripts/` | `set-volto-version.mjs` sets the Volto version that `make install` fetches, the floor job of the CI uses it for Volto 19.5.1. `aurora-locales.mjs` generates the Aurora adapter's `locales/<lang>/common.json` from the Volto adapter's po files, and `--check` fails when they differ (`make i18n` and `make lint` in `aurora/`), with tests for Node's own test runner. `check-guides.mjs` compares the guides' code blocks with the demo's files, with tests for Node's own test runner. `sample-content.mjs` adds sample pages and matching glossaries in English and German to a running acceptance backend, for trying an app by hand (`make acceptance-sample-content` in either app), with tests for Node's own test runner. `consumer-check.mjs` packs the core and the adapter, builds a Volto project that has the core only as a pnpm override, and checks that the build passes, that the core's code is in the server bundle exactly once, and that the client bundles contain it (`make consumer-check SHAPE=direct` or `policy` in `volto/`), with tests for Node's own test runner. `aurora-consumer-check.mjs` does the same for Plone Aurora (`make consumer-check` in `aurora/`): it builds a project from the Aurora app's own files, with the adapter as a tarball dependency and the core only as a pnpm override, and checks that the build passes, that the registry's generated files list both packages and both routes, that the core's code is in the server build exactly once and in the client bundles, that `public/locales/de/common.json` holds the adapter's strings, and that the lockfile holds exactly one copy each of `react-aria`, `react-i18next`, `@plone/registry`, and `@plone/react-router`: one snapshot, because pnpm installs one folder per snapshot, so one version whose peers resolve in two ways is two copies; with tests for Node's own test runner. `release/` holds the scripts of the release workflow: the checks before packing, the check of the tarball, and the dist-tag rule, with tests for Node's own test runner. Its `compare-tarballs.mjs` compares the contents of two tarballs, such as a staged one and a local pack, and `verify-staged.mjs` runs the maintainer's checks before approving a staged version |
| `.github/workflows/` | `main.yml`: code analysis, unit tests on Node 24 and 26, the floor job, which checks that Volto 19.5.1 is checked out and runs the unit tests and the type check against it, i18n, acceptance tests in Electron and Firefox, and `edit-terms.cy.js` and `session.cy.js` in Electron and Firefox against the caching backend; for the Aurora app in `aurora/`, its lint and unit tests, its acceptance tests in Electron and Firefox, and its `edit-terms.cy.js` and `session.cy.js` in Electron and Firefox against the caching backend. `docs.yml`: build, Vale, link check, GitHub Pages. `changelog.yml`: a news fragment in every pull request. `release.yml`: stages a release on npm, see [Releasing](#releasing) |
| `package.json`, `Makefile` | The root's `package.json` has the name, the version, the pin of pnpm, and nothing else, so that an install at the root links nothing. The root's `Makefile` has the targets for the documentation and the release. The release targets do not work on the branch `2.x`, because the release tooling still expects the layout of version 1 |

## Architecture rules

The source has four parts: the shared layers `core` and `react`, and an adapter for each frontend, `volto` and the Aurora adapter.
`core` and `react` live in the core package, `packages/plone-glossary-core/`; `volto` is the Volto adapter, `packages/plone-glossary/src/`.
The Aurora adapter, `packages/plone-glossary-aurora/`, is the frontend adapter for Plone Aurora, beside `volto`, under the same rules.

- `core`: the term matcher in plain TypeScript, the reading of the backend's answers, the sections of the list, the decision of the session, the reading of a login token's user id, the parameter that bypasses caches, the rules of the settings, and the matcher cache. It imports only relatively inside `core`.
- `react`: activation registry, trigger, popover, text view, localized text, and list view. It imports `core`, `react`, `react-dom`, `react-aria-components`, and `react-aria`, nothing else. It does not know Volto, Redux, or react-intl.
- `volto`: settings, store, loader, Slate integration, views. It may import everything Volto ships. It imports the core package only as `@bluedynamics/plone-glossary-core/core`, `@bluedynamics/plone-glossary-core/react`, and `@bluedynamics/plone-glossary-core/styles/glossary.css`, and nothing outside `src/` by a relative path.
- The Aurora adapter: registration, the loading of data, routing, the glossary view with its translations through `react-i18next`, and the Plate integration. It imports a package that its `peerDependencies` name, the core package only through the same three entry points, and nothing outside its own folder by a relative path.

What lives where:

- `core` holds what does not depend on a frontend: the matcher, the reading and joining of the backend's answers (`itemsOf`, `tooltipItemsOf`, `glossaryGroupsOf`, `sectionsOf`), the decision of the session (`mayShow`), the user id of a login token (`tokenSubject`), the parameter that lets the requests of a logged-in reader bypass caches (`uncachedPath` and `BYPASS_PARAMETER`, in `core/requests.ts`), the defaults and rules of the settings (`withDefaults`), and the matcher cache (`createMatcherCache`).
- `react` holds the localized text (`LocalizedGlossaryText`) and the glossary list view (`GlossaryListView`), next to the activation registry, the trigger, and the popover.
- A frontend's adapter holds only the glue to its frontend: registration, the loading of data, its store or loader state, routing, its i18n library, and Slate or Plate.
- What differs between the frontends enters through an injection point, never through an import.
  The link conversion is the argument of `createMatcherCache`.
  The route support, a function that tests a route and the default routes, is the second argument of `withDefaults`.
  `getMatcher`, `locale`, and `caseSensitive` are props of `LocalizedGlossaryText`.
  The router's hash and navigation type, the link component, the conversions of URLs and of HTML, the retry, and the six user-visible strings are props of `GlossaryListView`.
- Shared components take their user-visible strings from the adapter, so that each adapter keeps its own translations: po files for Volto, and for Aurora the JSON files in Aurora's format that `scripts/aurora-locales.mjs` generates from those po files.
- The exports of the core package are meant for the two adapters of this repository.
  Other use is possible but not planned, so the exports carry no compatibility promise of their own.
  The adapters pin the core to the exact version, which `workspace:*` does on publishing.
- Code moves into the core when both adapters use it.
  The bookkeeping of requests (the reducers' transitions, the marks of requests, and the marking of terms as out of date) and the reading of the session from Volto's store and cookie (`sessionOf`, `cookieToken`, and the fallback of `readSession` to the token) stay in the Volto adapter, by the maintainer's decision.
  The decoding of a token's user id (`tokenSubject`) and the parameter that bypasses caches (`uncachedPath`) are in the core, because both adapters use them.
- Code that cannot be shared within these rules stays in the adapters.
  Version 1's behavior is the guard: its Cypress suite and its unit tests keep their assertions.

Test files (`*.test.ts`, `*.test.tsx`, `test-utils.ts`) are exempt.
ESLint and the core package's `layers.test.ts` enforce the layers `core` and `react`, with the one set of rules in the core package's `eslint-layers.cjs` (`coreLayerOverrides(prefix)`; the root configuration calls it with the core's folder as prefix, the test with `''`); ESLint and the adapter's `src/layers.test.ts` enforce the boundary of `volto`.
`core` and `react` import statically only; ESLint rejects `import()` and `require()` there.
The ESLint patterns for `core` and `react` live in `packages/plone-glossary-core/eslint-layers.cjs`, which `.eslintrc.js` calls.
They assume that the files of `core` and `react` lie directly in their folders: a file in a subfolder gets errors for legitimate imports and needs patterns of its own.
For the adapter, the patterns depend on how deep a file lies below `src/`, so `.eslintrc.js` has an override per depth; the deepest one also covers every deeper folder, where it is stricter than needed.
A relative import that reaches another package, such as the core, is rejected whatever its spelling, because `import/no-relative-packages` resolves it.
The tests resolve each import and have no such assumption.
Every other source file of the core package has a rule too: a root file, such as the entry, imports no package and only `./core` and `./react`, and a file in any other folder imports no package and nothing outside its folder, so that a new folder forces a decision.
ESLint's patterns see static imports of the adapter only; dynamic `import()`, `require()`, and `import('...')` types of deep core paths in the adapter are caught by the resolving check in `src/layers.test.ts`.
The Aurora adapter has no ESLint: the root `.eslintrc.js` loads Volto and ignores the root's `aurora/` and `packages/plone-glossary-aurora/`, but not the Aurora app's specs in `cypress/aurora/`, which it lints with the other specs.
The adapter's boundary is enforced by the resolving check in its `layers.test.ts` alone, over every source file of the package but the tests and the configuration of the tests, with static imports, re-exports, dynamic `import()`, `require()`, `import('...')` types, and reference directives, and over the `@import` rules of its stylesheets.
Code in `core` and `react` must also be valid under React 19.

Dependencies:

- The packages have no third-party `dependencies`. Every imported third-party library is listed in `peerDependencies`.
- The only `dependencies` entry allowed is a package of this repository on another one, written `workspace:*`, which pnpm publishes as the exact version. The Volto adapter and the Aurora adapter depend on the core package so. Each also lists the core's peers among its own, because pnpm resolves a dependency's peers through the package that depends on it.
- Peer ranges of the Volto adapter follow Volto 19.5.1. Use only APIs that exist there. The core package's peers also allow React 19: `react` and `react-dom` `^18.2.0 || ^19.0.0`, `react-aria-components` `^1.22.1`, and `react-aria` `^3.53.1`, the version that Volto 19.5.1's catalog names and that `react-aria-components` 1.22.1 pins.
- Peer ranges of the Aurora adapter follow `@plone/aurora` 1.0.0-alpha.36: the core's peers with `react` and `react-dom` `^19.0.0`, `react-router` `^8.5.0`, and `@plone/registry`, `@plone/react-router`, `@plone/client`, `@plone/types`, and `platejs` at the floors that the manifests of Aurora's packages give, and `react-i18next` `^15.4.1`, which the glossary view imports for its strings, as Aurora's own packages translate. A further peer is added only for a package that the adapter imports.
- A new dependency, including a development dependency, needs a written justification in the commit message. A few lines of code are not a justification. The same holds for an override of a tool's version in an app's `package.json`.
- The popover reads react-aria's portal context (`useUNSAFE_PortalContext`). Under react-aria's `UNSAFE_PortalProvider` whose container is an element, as Plone Aurora renders its page with `.app-slot`, react-aria portals the popover into that container, where the frontend's theme applies. Without a provider, or when the provider's container is null, the popover passes react-aria-components' `UNSTABLE_portalContainer` with the body, which is deprecated and outside semver. In both cases it passes the body as `boundaryElement`, read so that a definition cannot replace it. The type of the two props in `GlossaryTrigger.tsx` stops compiling when a version drops `UNSTABLE_portalContainer`. Then wrap the popover in `UNSAFE_PortalProvider` with the body as its container where no provider gives one. `react-aria` is a peer of the core package and of both adapters, and the core, react-aria-components, and the frontend's provider must resolve one copy of it: react-aria keeps the portal context in that package, and with two copies the popover would read another context than react-aria-components.

Decisions that were made on purpose.
Do not change them without the maintainer:

- Terms are matched when text is rendered. Tooltips become interactive in the browser only. The glossary view is rendered on the server.
- The matcher never throws. It builds at most one search expression per case rule, never one pass per term. Terms are escaped, whole words match, the longest term wins.
- Every occurrence has a stable wrapper `span.glossary-term`. When active it also carries `glossary-term--active` and contains the trigger, a `span` with `role="button"` and `tabindex="0"` (class `glossary-term__trigger`), not a native `<button>`, because a button cannot wrap and be selected like text.
- Every string that `GlossaryText` renders sits in one stable wrapper `span.glossary-text`, the same element before and after the terms arrive, on the server and in the browser; after its first render, and while the text is a string or a value that React renders as nothing, the package changes nodes only inside its own elements (the popover's portal at the end of `body`, or of the container of react-aria's portal provider, aside), because a script that rewrites the caller's element, such as `shave`, would otherwise make React fail. `GlossaryText` therefore renders the same tree with and without terms: its `I18nProvider` stays rendered without terms, and removing it remounts every text when the terms arrive.
- `null`, `undefined`, `true`, and `false`, which React renders as nothing, get the empty wrapper like the empty string, so a text that changes between them and a string keeps its wrapper. Any other value that is not a string passes through without a wrapper. The documented limit stays: when a script has rewritten the caller's element and the caller then removes the text but keeps the element, React's own removal throws; the package does not repair the caller's element.
- The shipped TypeScript source type-checks under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `noPropertyAccessFromIndexSignature`, because a consumer's compiler checks the shipped source with the consumer's options. The tests keep only `exactOptionalPropertyTypes` (the other two would change about a hundred index reads in assertions), the demo adds `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` (bracket reads would change the code that the guides show). No branch without an observable effect is added for the compiler.
- No trigger inside links or other interactive elements, inside `aria-hidden="true"` or `inert` content, or inside `data-glossary="off"`.
- The Slate text leaf never changes stored content.
- No CSS rules on classes the package does not own.
- All options live under `config.settings.glossary`.
- On tooltip routes, terms are requested whenever the page's navigation root differs from the one the stored terms belong to, again after a successful content write through Volto's actions in the same tab, and again when the session changes. No polling, no retry loop, and only the answer of the latest request counts.
- Terms requested in a logged-in session are never shown to another session.
- Requests for terms of a logged-in session (a token in the store, or a cookie `auth_token` or `__ac` in the browser) carry a query parameter that changes with every request, so no cache answers them. Requests without a login carry none.
- The package inserts as HTML only what the backend's output filter has passed. The value `definition` of `@glossary_terms` is never stored or rendered; the glossary view takes its definitions from the glossary's `@tooltip_terms`.
- The public API is exactly what `src/index.ts` of the Volto adapter exports. Actions, reducers, and store keys are internal, and the package has no `exports` map.

## Environment and commands

Use Node 24 or 26 and the pnpm version pinned in `package.json`, through corepack.
The root's `package.json`, `volto/package.json`, and `aurora/package.json` pin pnpm with the hash of its tarball, so that corepack refuses another download; `corepack use pnpm@<version>` changes the version and the hash together in the folder where it runs, so run it in all three.
Do not install global tools and do not change the Node installation of the machine.
The make targets call `pnpm`.
If it is not on the path and your Node ships corepack (`corepack --version` answers), let corepack put its shims into a folder of your own and put that folder first in the path:

```shell
mkdir -p ~/.local/corepack-bin
corepack enable --install-directory ~/.local/corepack-bin pnpm
export PATH=~/.local/corepack-bin:$PATH
```

The CI installs corepack with `npm i -g corepack@latest` before `corepack enable`, on every Node version.
Without corepack, a pnpm of the version pinned in `package.json`, in a folder of your own that comes first in the path, serves the same purpose.

The targets of the Volto development app run in `volto/`, and so do the `pnpm` commands below.
An install at the repository's root installs nothing.

```shell
cd volto
make install     # fetch Volto into volto/core/, install, build Volto's dependencies, link cypress/node_modules
make lint        # ESLint without warnings, Prettier, Stylelint, the type check (source, tests, demo, options per tsconfig),
                 # and the check that the guides show the demo's code
make format      # fix what can be fixed automatically
make ci-test     # unit tests with coverage thresholds, then the tests of the scripts in scripts/
make ci-i18n     # fails when the locales are out of sync, `make i18n` syncs them
                 # it compares the whole working tree, so it also fails on any uncommitted change: commit first
```

The target `consumer-check` builds a Volto project that installs the adapter and the core from tarballs, as a real project does, and fails when an assertion about the build does not hold.
The development app lists the core itself, so only this target checks the path where the core is the adapter's dependency alone.
`make consumer-check SHAPE=direct` lists the adapter in the project's `volto.config.js`, and `SHAPE=policy` lists it in a policy add-on, the shape the README documents.
Each run takes a minute or two and needs the network, because it fetches Volto and installs the dependencies.
The consumer project has no lockfile and fetches `mrs-developer` unpinned, so a failure can also come from a newer dependency.
The folder of the project lies under the system's temporary folder and is removed at the end, unless you run `node ../scripts/consumer-check.mjs --shape direct --keep`.

The lint tools run in `volto/` and read the configuration at the root: `.eslintrc.js`, `.prettierrc`, and `.stylelintrc`.
`.eslintrc.js` resolves its modules from `volto/` and takes Volto from `volto/core` only.
The unit tests resolve the ESLint of the adapter's `layers.test.ts` from `volto/` too, in the adapter's `vitest.config.mjs` and, for its types, in its `tsconfig.test.json`.
The core package's tests, `layers.test.ts` included, and its type check need no Volto: its `package.json` lists `eslint`, `@typescript-eslint/parser`, `@types/eslint`, `@types/node`, and `jsdom` itself, and `react-major.test.ts` fails when the React that the tests find does not lie below `volto/` with major version 18 or below `aurora/` with major version 19.
A `pnpm install` inside a package's folder, without a workspace above it, makes that folder a workspace root of its own: it writes a `pnpm-lock.yaml` and a `node_modules` there, and installs the newest React that the peer ranges allow, which lies below no app.
Install only through an app's `make install`, never inside a package folder.
The adapter's `babel.config.js`, which the i18n extraction reads, resolves its preset and plugin from `volto/` as well.

The targets of the Plone Aurora development app run in `aurora/`, and so do the `pnpm` commands for the Aurora adapter:

```shell
cd aurora
make install     # install the app, the core, and the adapter, fetch Cypress's binary, link cypress/node_modules
make lint        # Prettier on the core, the adapter, the app's own files, and cypress/aurora/,
                 # the check that the adapter's translations match the po files, then the type checks of the core and the adapter
make format      # fix the formatting
make i18n        # generate the adapter's translations from the Volto adapter's po files
make ci-test     # the core's unit tests under React 19 with coverage thresholds, then the adapter's
make consumer-check  # a project that installs the adapter and the core from tarballs, builds it, and checks the build and the lockfile
                 # runs by hand, takes minutes, and needs the network; CONSUMER_CHECK_ARGS=--keep keeps the project's folder
make start       # development server on port 3000, against the backend in PLONE_API_PATH
```

There the core's tests run under React 19 and its type check runs against React 19's types: `aurora/package.json` overrides `@types/react` and `@types/react-dom` to version 19 for the whole workspace, the core's development dependencies included.
The two apps are not installed side by side.
`make install` in one app links `packages/plone-glossary-core/node_modules` and `cypress/node_modules` into that app's installation, so after work in one app run `make install` in the other before its checks.
Port 3000 serves one app's frontend at a time.

The documentation in `docs/` needs `uv`, which keeps the Python environment in `docs/.venv`.
Its targets run at the repository's root:

```shell
make docs-html             # Sphinx build, a warning fails it, the first run needs the network
make docs-vale             # Vale style and spelling checks, an error fails them, needs the network
make docs-linkcheckbroken  # link check, fails on a broken link, needs the network
```

Run one test file, in `volto/`:

```shell
pnpm --filter @bluedynamics/plone-glossary-core exec vitest run core/matcher.test.ts
pnpm --filter @bluedynamics/plone-glossary exec vitest run src/volto/settings.test.ts
```

In `aurora/`, the core's test files run the same way, and the adapter's as

```shell
pnpm --filter @bluedynamics/plone-glossary-aurora exec vitest run layers.test.ts
```

Acceptance tests need Docker and three processes, all started in `volto/`:

```shell
make ci-acceptance-backend-start      # container plone-glossary-acceptance-backend, port 55001
make acceptance-frontend-prod-start   # builds and serves the frontend on port 3000
make ci-acceptance-test               # Cypress, ACCEPTANCE_BROWSER=electron|chrome|chromium|firefox
make acceptance-backend-stop
```

Run one spec with an absolute path in `ACCEPTANCE_SPECS`, because Cypress runs from `volto/core/packages/volto`:

```shell
make ci-acceptance-test ACCEPTANCE_BROWSER=firefox ACCEPTANCE_SPECS=$(realpath ../cypress/tests/keyboard.cy.js)
```

The Aurora app has the same targets in `aurora/`, against the same backend.
There `make acceptance-frontend-prod-start` builds the app and serves it with `plone-aurora-serve` on port 3000, with `PLONE_API_PATH` set to the acceptance backend and a fixed `COOKIE_SECRET`, and `ACCEPTANCE_SPECS` defaults to the specs in `cypress/aurora/`.
Cypress runs from `aurora/`, at the version that `volto/` pins.

The specs `edit-terms.cy.js` and `session.cy.js` also run against a backend that caches the glossary terms, as `collective.glossary` 3.2.0 sets it up with `plone.app.caching`.
The CI job `acceptance-caching` runs them there in Electron and Firefox.
Start that backend instead of the plain one, then run them:

```shell
make ci-acceptance-backend-caching-start   # the same container, with plone.app.caching
make ci-acceptance-test-caching            # both specs, with caching enabled for the run
```

The whole suite does not run against that backend: the browser keeps answers without a login from one test to the next.
A check before each spec fails the run when the caching of the backend's glossary endpoints does not match the target.

To try an app by hand, run these in `volto/` or `aurora/`, the first in a terminal of its own:

```shell
make ci-acceptance-backend-start     # the backend on port 55001, until make acceptance-backend-stop
make acceptance-sample-content       # sample pages and matching glossaries in English and German
make acceptance-frontend-dev-start   # the development server, http://localhost:3000/en
```

The backend installs collective.glossary each time it starts and answers only then; until then the second line fails and says so, and can run again.
The sample's start pages are `/en` and `/de`, and the login is `admin` with the password `secret`.
The sample stays in the robot server's base storage, which the acceptance specs' reset after each test does not clear, so their fixture would collide with it: restart the backend before running the acceptance tests.

`volto/package.json` pins Cypress to 15.21.2 with a pnpm override.
Cypress 15.16.0, which Volto 19.8.2 brings, crashes in Chrome 158 between two specs.
Remove the override when Volto's catalog pins 15.21.2 or later.

Coverage thresholds: `core/**` and `react/**` of the core package 100 percent, by the core package's own tests, under React 18 in `volto/` and under React 19 in `aurora/`, and each adapter at least 90 percent.
Do not add unreachable guard branches to satisfy them.

## How we work

1. **Understand first.** Read the code, its tests, and the reference documentation before you change behavior.
2. **Agree on the design before larger work.** Anything beyond a small fix starts with a short written design that the maintainer approves. A significant change to the architecture is always discussed first.
3. **Test first.** A fix comes with a test that fails before the fix and passes after it. A feature comes with tests for its behavior, including keyboard use.
4. **Never weaken an existing test** to make a change pass. If a test looks wrong, say so and ask.
5. **Treat failure paths as work items.** When you find an input or a state that can go wrong, record it with a test. Then fix it, or document it as a limit in words a user of the package understands. Fix it if it can break the page, lose data, mislead a reader, or shut out keyboard, touch, or screen reader users. Document it if a fix needs a redesign or trades one group of users against another, and name the trade.
6. **Verify browser behavior in a browser.** Focus, pointer, selection, and layout belong in the acceptance suite, jsdom is not enough. Run Firefox in addition to a Chromium browser when you touch focus or pointer handling.
7. **Get an independent review.** A change beyond a small fix is reviewed by someone who did not write it, a second agent or a person, before it counts as done.
8. **Verify before you report.** Run lint, unit tests, and the i18n check, plus the acceptance tests when behavior in the browser changed. Report what you ran and what failed. Do not call something done that you have not seen pass.
9. **Leave nothing running.** Stop dev servers, watchers, and containers you started. Only start and remove Docker containers whose names begin with `plone-glossary-acceptance`.

## Git, changelog, and releases

- Write Conventional Commits (`fix(react): ...`, `test(core): ...`, `docs: ...`), small and focused.
- A commit or a text on the forge (issue, pull request, comment, release note) that an AI model helped with ends with the trailer `Assisted-by: <model name>`. No `Co-Authored-By`, no "Generated with" footer, no email address.
- Maintainers work directly on `main`. Do not create branches or pull requests unless the maintainer asks for one. Contributions from outside come as pull requests.
- After the first release, every change that a user of the package can notice gets a news fragment in `packages/plone-glossary/news/`, named `<issue or +slug>.<type>` with the type `breaking`, `feature`, `bugfix`, `internal`, `documentation`, or `tests`. The fragments in the folder before the first release are that release's; until then, change them instead of adding more. The Changelog workflow requires a fragment in every pull request unless it carries the label `skip changelog`.
- Pushing needs the maintainer's go-ahead. Tagging, creating a release, and publishing to npm need explicit approval each time. For the publish, the maintainer gives it by approving the staged version on npmjs.com.
- Do not commit working notes such as plans, specifications, and review ledgers; keep them in a folder that git ignores. Do not commit coverage or build output.

### Releasing

The maintainer releases, never an agent; the steps are written down here once.
A release has two halves.
`make release` writes the version and the changelog, commits, tags, pushes, and creates the GitHub release.
It refuses to run without a version on make's command line, and it never publishes: `.release-it.json` sets `plonePrePublish.publish` to `false`.
The pushed tag starts the workflow `.github/workflows/release.yml`, which stages the package on npm through trusted publishing (OIDC), with provenance.
It needs no npm token and no secret.
A staged version is not public until the maintainer approves it on npmjs.com with the second factor, after the checklist below.

The workflow needs two things set up once.
Set up both on the day of the first release through the workflow, the environment first.

1. The GitHub environment `npm`, in the repository's settings, Environments.
   Its job is to stop a run that stages from any ref but a version tag: only a job in this environment gets a token that npm accepts, and the environment lets only matching tags deploy.
   It does not stop a pushed version tag on a commit with a changed workflow; the checklist does.
   GitHub creates a missing environment without any rule when a workflow that names it runs, so create it before the first run, and check its rule if a run created it first.
   - Deployment branches and tags: "Selected branches and tags", one rule of the type Tag with the name pattern `[0-9]*.[0-9]*.[0-9]*`.
   - "Allow administrators to bypass configured protection rules": off.
   - No required reviewers, no wait timer, no secrets: the approval on npmjs.com is the one gate.
2. The trusted publisher on npmjs.com: the package's settings, section "Trusted publishing", publisher GitHub Actions.
   A new trusted publisher expires unless a publish through it succeeds within two days; delete an expired one and add it again.
   npm's documentation does not say whether staging alone counts as that publish, so approve the first staged version within the two days.
   npm does not check the values when they are saved, and they are case-sensitive.
   The package's settings page offers to edit a trusted publisher; npm's documentation describes deleting it and adding it again.

| Field | Value |
| --- | --- |
| Organization or user | `bluedynamics` |
| Repository | `plone-glossary` |
| Workflow filename | `release.yml` |
| Environment name | `npm` |
| Allowed actions | `npm stage publish` only, which is always allowed; leave `npm publish` and `npm dist-tag` off |

After the first release through the workflow, set the package's "Publishing access" on npmjs.com to "Require two-factor authentication and disallow tokens", as npm recommends.
A maintainer then publishes interactively with the second factor, so the manual fallback below keeps working, and the trusted publisher is not affected.

```shell
git status --short && git tag    # nothing, then the tags of the earlier releases
npm view @bluedynamics/plone-glossary versions dist-tags
CI=true make release-dry-run VERSION=1.0.0-alpha.2
GITHUB_TOKEN=$(gh auth token) make release VERSION=1.0.0-alpha.2
git describe --exact-match --tags HEAD && git status --short   # the version, then nothing
git rev-parse 'refs/tags/1.0.0-alpha.2^{commit}'   # the released commit: note it for the checklist
```

- `CI=true` keeps the dry run from opening the browser on a prefilled GitHub release form, where a click would create the tag and a release. The dry run still writes a changed version into `packages/plone-glossary/package.json`; restore the file.
- `make release` writes the version, builds `CHANGELOG.md` from the news fragments and deletes them, commits "Release <version>", tags `<version>`, pushes `main` with every annotated tag on it that the remote lacks, and creates the GitHub release, a prerelease for a prerelease version. It asks before each of the last four steps.
- The workflow's job "Check and pack" fails unless the tag equals the version in both `package.json` files, the tagged commit is on `main`, the version is not on npm yet, and its dist-tag would not move backwards. It also fails when `packages/plone-glossary/package.json` has another name or another `repository.url` than `git+https://github.com/bluedynamics/plone-glossary.git`: npm's trusted publishing requires that it matches the repository. Its Node.js is pinned in `NODE_VERSION`; staging needs npm 11.15.0 or later, and the job checks that.
- Right after its checkout the job refuses a tag whose tree holds anything but regular files and folders, in git's tree and in the working tree (`scripts/release/check-tree.mjs`): a symbolic link could make a step read or run something else than the tree, such as `mrs.developer.json` pointing to JavaScript or `node_modules` pointing into the workflow's own scripts. It fetches Volto always from `https://github.com/plone/volto.git`; `mrs.developer.json` chooses the tag, which `scripts/release/volto.mjs` reads as JSON and accepts only when it looks like a version, and Volto's checkout is refused in the same way.
- The job then fetches Volto into `core/`, installs the package's dependencies without their scripts, and packs with `scripts/release/pack.mjs` as `pnpm publish` did, so that no code of the tag or of a dependency runs. The install loads the root's `.pnpmfile.cjs`, which gives pnpm Volto's catalog and whose checksum the lockfile records. `pack.mjs` starts corepack and pnpm in the root, with the root as pnpm's workspace root, so that no `package.json`, `pnpm-workspace.yaml`, or `.pnpmfile.cjs` further down chooses the pnpm or the code that runs. It copies `README.md` and `LICENSE` into the package itself, runs `pnpm --dir packages/plone-glossary pack` without scripts and without a pnpmfile, and removes the copies: pnpm and npm run a package's `prepack` and `postpack` through a `PATH` that starts with `node_modules/.bin`, where an executable of a dependency named `sh` or `cp` would run instead of the system's. The job checks the tarball against the file list that npm derives from the `files` field with scripts off, plus the two copies, which must have the bytes of the root's files, and its manifest: no `workspace:` left, no field `tag`, `publishConfig` exactly `{ "access": "public" }`, and the Volto of `mrs.developer.json` as development dependency. npm would take a `tag` or another `publishConfig` key as an option.
- It rehearses the staging with npm's `--dry-run`, without a token. npm then reads the tarball, refuses an invalid dist-tag, and refuses a final version that is on npm already; it checks a prerelease against nothing, and it skips the OIDC exchange, the provenance, and the upload.
- The job "Stage on npm" runs in the environment `npm` and is the only job that may request an OIDC token. It stages exactly that tarball with `npm stage publish --provenance` under the dist-tag. The run's summary lists the version, the dist-tag, the number of files, the checksums, and the stage ID.
- The shasum of a pack with `pack.mjs` on your own machine may differ from the run's, because pnpm writes the replaced `workspace:` entries of `devDependencies` in a random order. `node scripts/release/compare-tarballs.mjs <first.tgz> <second.tgz>` compares contents: the same files with the same modes, the same bytes, and `package.json` as the same data in any key order. It reads only what a pack of this package contains and refuses anything else with the entry and the reason, such as a header with a wrong checksum, an entry that is not a regular file with the mode 644 or 755 below `package/`, a path that occurs twice, or anything after the end of the archive: npm's own reader would read such a tarball differently. The workflow's tarball check reads it the same way.
- The dist-tag is computed, never typed. A final version gets `latest`. A prerelease gets `latest` while npm has no final version of the package, and afterwards its prerelease name, `alpha`, `beta`, or `rc`; another prerelease name fails the run. The stub version `0.0.0-stage`, which the registry created at the first upload, is not a final version. `npm view @bluedynamics/plone-glossary versions dist-tags --json | node scripts/release/dist-tag.mjs <version>` prints the dist-tag.
- A dist-tag never moves backwards. When it points to a higher version, as for a final `1.0.5` after `1.1.0`, the run fails, and so does the command above. Its message names the dist-tag of the version's line, `latest-1.0` for `1.0.5`; publish such a backport with the manual fallback under that dist-tag.
- A prerelease dist-tag that points below `latest` is stale. `alpha` points to `1.0.0-alpha.1`, published by hand. Once `npm view` shows the first prerelease from the workflow under `latest`, remove `alpha` with `npm dist-tag rm @bluedynamics/plone-glossary alpha`, which asks for the second factor. After a final version, do the same for `alpha`, `beta`, and `rc`.

Before you approve, check facts that a run cannot write itself.
Anyone with write access to the repository can start a run that stages, push or move a tag, and change `main`, this file included. The trusted publisher looks neither at the ref nor at the workflow's content, so the run's summary proves nothing.
The steps protect against such an account, not against a compromised machine of yours: `make release` and every development command run the project's tools and dependencies there, with your logins. `git show --stat 'refs/tags/<version>^{commit}'` in step 2, and the list of check 2, show what `make release` wrote.
`scripts/release/verify-staged.mjs` checks those facts. Follow these steps on release day, top to bottom.
The commands of the steps are written for bash; in another shell, such as fish, start `bash` first.
When a step prints anything else than it says, stop and do not approve; reject the staged version if you cannot explain the difference, see "Staged, but wrong" below.

1. Find the previous release, because the anchor of every check is its commit: `npm view @bluedynamics/plone-glossary versions --json` lists the published versions; take the highest below `<version>`, never `0.0.0-stage`.
2. In the checkout where you ran `make release`, note the released commit and read what changed in these steps, because only your own checkout knows which commit you tagged and holds your own tag of the previous release:

   ```shell
   git rev-parse 'refs/tags/<version>^{commit}'   # the released commit, which the release steps above print too
   git show --stat 'refs/tags/<version>^{commit}'   # what make release wrote: the versions, CHANGELOG.md twice, the removed news fragments
   git diff 'refs/tags/<previous version>' 'refs/tags/<version>' -- AGENTS.md   # read every change to this section before you follow it
   ```

   For `1.0.0-alpha.2`, the first release through the workflow, this section is new; it was reviewed with the commit of `main` that you reviewed.
3. Get the anchor's hash without running code of the repository, because a tag can be moved and the scripts that check must not come from it:

   ```shell
   npm view @bluedynamics/plone-glossary@<previous version> dist.attestations.url
   ```

   If it prints nothing, the previous release was published by hand, and the anchor is the commit of `main` that you reviewed for this release. Otherwise read the commit from the provenance at that address:

   ```shell
   curl -s <that url> | node -e '
   const all = JSON.parse(require("fs").readFileSync(0)).attestations;
   const slsa = all.find((a) => a.predicateType === "https://slsa.dev/provenance/v1");
   const statement = JSON.parse(Buffer.from(slsa.bundle.dsseEnvelope.payload, "base64"));
   const build = statement.predicate.buildDefinition;
   console.log(statement.subject[0].name, JSON.stringify(build.externalParameters.workflow));
   console.log(build.resolvedDependencies[0].digest.gitCommit);'
   ```

   The first line must name `pkg:npm/%40bluedynamics/plone-glossary@<previous version>` and the workflow `.github/workflows/release.yml` of `https://github.com/bluedynamics/plone-glossary` at `refs/tags/<previous version>`. The second line is the anchor. These lines do not compare the provenance with the tarball's integrity on npm; the command does.
   With provenance, `git rev-parse 'refs/tags/<previous version>^{commit}'` in the checkout of step 2 must then print the anchor too: your own tag and npm's provenance name the same commit. Without provenance, as for `1.0.0-alpha.2`, the anchor is the commit of `main` that you reviewed, not the commit of the previous release, and nothing has checked what changed after your review: `git diff --stat <anchor> 'refs/tags/<version>'` in the checkout of step 2 may list only the version in both `package.json` files, `CHANGELOG.md` in the root and in the package, and the news fragments that the release removed. Read anything else before you go on.
4. Make a clone of your own for the release scripts, checked out by the anchor's hash only, with no hooks and without your git configuration, because the scripts that check must be exactly the anchor's and nothing else may run in that clone: a filter driver of yours would run on the tip of `main`, which anyone with write access chooses. Never use a worktree of another checkout. Use a new shell for steps 4 to 7.

   ```shell
   export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1   # git reads no configuration of yours or of the system
   hooks=$(mktemp -d)   # an empty folder: no hook runs
   trusted=$(mktemp -d)/plone-glossary
   git -c core.hooksPath="$hooks" clone --no-checkout https://github.com/bluedynamics/plone-glossary.git "$trusted"
   git -C "$trusted" config core.hooksPath "$hooks"
   git -C "$trusted" -c advice.detachedHead=false switch --detach <anchor>
   ```

5. Run the checklist, because it decides checks 1, 3, 4, and 5 for you. It needs `gh` and `npm` logged in as you (`npm whoami` shows the login) and `corepack` (`corepack --version`). Node.js 24 bundles corepack, Node.js 25 and later do not: there, install it into a folder of your own with `npm install --prefix ~/.local/corepack corepack` and put `~/.local/corepack/node_modules/.bin` first in your path. Add `--anchor <anchor>` when the previous release has no provenance, as for `1.0.0-alpha.2`. The run's summary names the stage ID, and so does `npm stage list @bluedynamics/plone-glossary`. Run no `make install` for this, because it runs code that check 2 does not show; the command sets up its own checkout of the released commit.

   ```shell
   node "$trusted"/scripts/release/verify-staged.mjs <version> <stage-id> --commit <released commit>
   ```

6. Read check 2 in full, because only you can judge what changed since the anchor: it lists every file that changed, and `*` marks what the pack job runs or reads. When check 5 says "Not run", it names what changed of the root's files and fields that decide which pnpm runs and which code of the commit the install runs: read those changes, and run the command again with `--reviewed-pack-code` only if you accept them, because then that code runs on your machine.
7. Approve only when the command ends with "Every check that this command decides passed" and check 2 holds no surprise, because the approval is the only gate: in the tab "Staged Packages" of the account settings on npmjs.com, with the second factor. `npm stage approve <stage-id>` in a terminal does the same.

What the command establishes, and what it does not:

- It takes the previous release from the versions that npm lists as published, and the anchor from npm's provenance of it. It reads the provenance from the registry and checks its package, its tarball's digest against npm's integrity, and its workflow, repository, and ref; it does not verify the provenance's Sigstore signature.
- An anchor named with `--anchor` is your statement. The command prints it as READ, not PASS, and checks only that the clone has that commit and is at it, that it is an ancestor of the released commit, and that the released commit has its `release.yml` and `scripts/release`. With provenance, a different `--anchor` stops the command.
- It stops, and prints only the reason, when its clone is a worktree, borrows objects, or is not at the anchor; when a release script differs from the anchor's by content, or is a symbolic link; when the tag of the previous release does not point to the provenance's commit; and when the tag `<version>` on origin does not point to `--commit`. It compares the release scripts with the anchor's once more at the end and fails when they changed during the run.
- Every git command runs without hooks, without fsmonitor, without replace references, without your global and the system's git configuration (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`), and without the shell's `GIT_` variables, so that no filter driver or other command of yours runs on a tree that you did not choose. git still reads each repository's own configuration.
- Before check 5 runs anything of the commit, it compares with the anchor what still decides code that runs, all in the root: `.pnpmfile.cjs`, which the install loads; `.npmrc`, `pnpm-workspace.yaml`, and the field `pnpm` of `package.json`, which can name a pnpmfile or config dependencies for the install; and the fields `packageManager` and `devEngines` of `package.json`, which choose pnpm. It reads them as data. When any of them changed, check 5 runs nothing and fails with their names, until you pass `--reviewed-pack-code`. Nothing else of the tree chooses what runs, so nothing else is gated: a changed `pnpm-lock.yaml`, `scripts`, or a file further down changes content at most, which check 2 shows and check 5 compares. `mrs.developer.json` chooses Volto's tag and nothing else: the command reads it as JSON, accepts only Volto's own repository `https://github.com/plone/volto.git` and a tag that looks like a version, and fetches from that address, so it decides which Volto release's catalog and versions the install and the pack see, which is content.
- Before it reads anything of its checkout of `--commit`, it refuses a tree that holds anything but regular files and folders: git's tree of the commit must have no symbolic link and no submodule, every tracked path in the working tree must be a regular file in real folders, and so must everything in the package's folder. It reads `mrs.developer.json` as JSON, fetches Volto only from `https://github.com/plone/volto.git` at a tag that looks like a version, and refuses Volto's checkout in the same way. When the pin cannot be read, it says why: reject the version and release a fixed one.
- For check 5 it downloads the staged tarball and reads it into memory. When `npm stage list` names a `shasum` of 40 hexadecimal digits, the tarball must have that SHA-1; otherwise the command says that it takes the downloaded bytes as they are. Only then does it set up a checkout of `--commit` of its own as the release workflow's pack job does: Volto at the tag that `mrs.developer.json` pins, `corepack pnpm install --frozen-lockfile --ignore-scripts --filter @bluedynamics/plone-glossary` in the root, with the root as pnpm's workspace root, and the pack of `pack.mjs`. The command fails when they changed the download or the checkout, and it removes the checkout at the end.
- What runs on your machine during the checklist: the anchor's release scripts in your clone, and the pinned tools: git, Node.js, corepack, and the pnpm that the root's `packageManager` pins with its hash. Of the released commit only the root's `.pnpmfile.cjs` runs, in the install, and config dependencies if the root's settings named any; the gate covers both. No script and no code of a dependency runs, and in the pack nothing of the commit runs at all. corepack and pnpm get `PATH` and `HOME` of your shell and nothing else of it, and every program that the command starts gets your `PATH` without its relative entries: an entry such as `./node_modules/.bin` would find a dependency's `git` or `node` in the checkout; corepack reads no `.corepack.env` (`COREPACK_ENV_FILE=0`, as in the release workflow) and gets a new, empty home, so that it downloads pnpm and checks the hash: corepack 0.36 does not check the hash of a pnpm that it downloaded before.
- It only reads. It fetches origin into its clone and Volto into its own checkout, and runs `git`, `gh run list`, `npm view`, `npm stage list`, `npm stage download`, and corepack's pnpm. npm runs outside any checkout, against the public registry. It approves, rejects, and publishes nothing.
- It prints PASS, FAIL, or READ for the setup and for each check below, and exits with 1 unless every check that it decides passes. READ means that you decide: on the anchor that you named, and on check 2.
- It reads the fields `id`, `packageName`, `version`, `tag`, and `shasum` of `npm stage list --json`, and the provenance's fields, as npm 11.19.1 and npm's attestations write them. Until the first release through the workflow, it has not read a real staged version or a real provenance of this package.

A tag ruleset that forbids updating and deleting version tags (`[0-9]*`), with an empty bypass list, would make moved tags impossible on GitHub's side. It is a setting of the repository that the maintainer decides.

When the command cannot run, or to see each step, run the checklist by hand with the clone of steps 1 to 4, in a new shell. Read the output of both `diff --stat` lines before the install, which runs the root's `.pnpmfile.cjs`:

```shell
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1   # git reads no configuration of yours or of the system
export PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep '^/' | paste -sd: -)"   # no relative entry, such as ./node_modules/.bin, finds a dependency's executable in the checkout
git -C "$trusted" fetch origin --tags
git -C "$trusted" rev-parse HEAD 'refs/tags/<previous version>^{commit}' 'refs/tags/<version>^{commit}'   # the anchor twice (without provenance only the first counts), then the released commit
git -C "$trusted" status --short   # nothing
git -C "$trusted" merge-base --is-ancestor <released commit> refs/remotes/origin/main && echo "on main"
git -C "$trusted" diff --stat <anchor> <released commit> -- .github/workflows/release.yml scripts/release .pnpmfile.cjs .npmrc .corepack.env pnpm-workspace.yaml pnpm-lock.yaml mrs.developer.json Makefile package.json packages/plone-glossary/package.json packages/plone-glossary/.npmrc packages/plone-glossary/.npmignore packages/plone-glossary/.gitignore
git -C "$trusted" diff --stat <anchor> <released commit>   # every file that changed
gh run list -R bluedynamics/plone-glossary --workflow release.yml --event push --commit <released commit> --json headBranch,headSha,conclusion,url
npm stage list @bluedynamics/plone-glossary --json
npm view @bluedynamics/plone-glossary versions dist-tags --json | node "$trusted"/scripts/release/dist-tag.mjs <version>
staged=$(mktemp -d) && (cd "$staged" && npm stage download <stage-id>) && sha1sum "$staged"/*   # the shasum that npm stage list names
checkout=$(mktemp -d)/plone-glossary && git clone --quiet --no-local --no-checkout "$trusted" "$checkout" && cd "$checkout" && git -c advice.detachedHead=false checkout --quiet --detach <released commit>
node "$trusted"/scripts/release/check-tree.mjs   # regular files and folders only: no symbolic link, no submodule
volto_tag=$(node "$trusted"/scripts/release/volto.mjs)   # the tag only, read as JSON
git init --quiet core && git -C core fetch --quiet --depth 1 -- https://github.com/plone/volto.git "+refs/tags/$volto_tag:refs/tags/$volto_tag" && git -C core checkout --quiet --detach "refs/tags/$volto_tag^{commit}"
node "$trusted"/scripts/release/check-tree.mjs core   # regular files and folders only
corepack_home=$(mktemp -d)   # corepack downloads pnpm anew and checks its hash
env -i PATH="$PATH" HOME="$HOME" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 COREPACK_ENV_FILE=0 COREPACK_HOME="$corepack_home" NPM_CONFIG_WORKSPACE_DIR="$PWD" corepack pnpm install --frozen-lockfile --ignore-scripts --filter @bluedynamics/plone-glossary
folder=$(mktemp -d) && env -i PATH="$PATH" HOME="$HOME" COREPACK_ENV_FILE=0 COREPACK_HOME="$corepack_home" node "$trusted"/scripts/release/pack.mjs "$folder"   # no script runs
sha1sum "$staged"/* && git status --short   # the same SHA-1 as before the pack, then nothing
node "$trusted"/scripts/release/compare-tarballs.mjs "$staged"/*-<stage-id>.tgz "$folder"/bluedynamics-plone-glossary-<version>.tgz
```

When the previous release has no provenance, the released commit must also have the anchor's release tools:

```shell
git -C "$trusted" diff --stat <anchor> <released commit> -- .github/workflows/release.yml scripts/release   # nothing
```

The checks:

1. The released commit is on `main`: the `merge-base` line prints "on main".
2. Nothing that the pack job, or your own setup and pack, runs or reads changed unnoticed since the anchor, and nothing else either: the second `diff --stat` line lists every file that changed. The first one covers the workflow, the release scripts, pnpm's configuration (`.pnpmfile.cjs`, `.npmrc`, `pnpm-workspace.yaml`), corepack's `.corepack.env`, which nothing should have, the lockfile, `mrs.developer.json` and the `Makefile`, both `package.json` files, and the package's `.npmrc`, `.npmignore`, and `.gitignore`, which npm and pnpm read when they pack. The package has no `.npmrc` and no `.npmignore` today, so a line for either means that one appeared. Between two releases, expect the version in both `package.json` files, and the lockfile when dependencies changed. Read every other change with `git -C "$trusted" diff <anchor> <released commit> -- <path>`; in `package.json` look at `files`, `publishConfig`, `packageManager`, and the dependencies.
3. The push of the tag started the run that staged: `gh` lists exactly one run, with `headBranch` the version, `headSha` the released commit, and `conclusion` success.
4. npm lists exactly one staged version, and of this package. Its version is the tag, and its tag is the dist-tag that the trusted `dist-tag.mjs` prints.
5. The staged tarball has the contents of your own pack of the released commit: the trusted comparison prints "The tarballs have the same contents". When it refuses the staged tarball, which a pack would not produce, reject the version.

The registry then needs a few minutes, for the first alpha about six; until then `npm view` shows the old state.
Check with `npm view @bluedynamics/plone-glossary dist-tags`.

If a step fails:

- The push: nothing is on npm yet. The commit, the tag, and `packages/plone-glossary/.changelog.draft` stay local. If `origin/main` moved, rebase onto it and tag the release commit again. Push with `git push --follow-tags origin main`, which starts the workflow, and create the GitHub release as in the next point.
- The GitHub release, after the push: run `gh release create <version> --prerelease --title <version> --notes-file packages/plone-glossary/.changelog.draft` (without `--prerelease` for a final version), then remove the draft.
- The job "Check and pack": nothing is on npm. Its annotations name the cause. A run that stages takes the workflow and the scripts from the tagged commit, so a fix on `main` reaches later tags only. If the cause is in the tagged commit, the workflow included, release the next version with the fix, or use the manual fallback for this one. Otherwise fix the cause and run the workflow again, with "Re-run all jobs" on the run's page or with the manual start.
- The job "Stage on npm": nothing is public. A failure after the upload, such as a timeout, can leave the version staged, and a version cannot be staged twice. Look with `npm stage list @bluedynamics/plone-glossary` first: approve or reject a staged version instead of running again. Otherwise the log of the step "Stage" names the reason, mostly a trusted publisher or an environment that does not match, or a trusted publisher that expired. Fix it and use "Re-run failed jobs"; the run keeps the checked tarball for 14 days.
- The manual start: on GitHub, Actions, workflow "Release", "Run workflow", "Use workflow from" the tag (tab "Tags"), the version as `tag`, "Dry run" off. In a terminal: `gh workflow run release.yml --ref <version> -f tag=<version> -f dry_run=false`. A run that stages must start from the tag: the workflow refuses another ref, the environment lets only version tags deploy, and the provenance names the tagged commit. Its run was not started by a push, so check 3 of the checklist does not apply, and `verify-staged.mjs` reports it as failed; check the run's ref and commit on its page instead. A dry run, the default, may start from `main` and stages nothing. For a version on npm it checks that the tarball has the contents of the published one.
- Staged, but wrong: reject it in the tab "Staged Packages", or with `npm stage reject <stage-id>`; both ask for the second factor. `npm stage download <stage-id>` saves the staged tarball for a closer look. After a rejection the version can be staged again, with another dist-tag too. A version that was approved can never be published again.

The fallback, when the workflow cannot stage, is a manual publish, as of `1.0.0-alpha.0` and `1.0.0-alpha.1`, of a tarball that you pack and check first.
Reject a staged version of the same number first: the registry refuses a version that is staged.
A publish from a terminal has no provenance.
Right after `make release`, on `main` at the tagged commit:

```shell
export PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep '^/' | paste -sd: -)"   # no relative entry, such as ./node_modules/.bin, finds a dependency's executable in the checkout
npm whoami        # an account that may publish under @bluedynamics
npm view @bluedynamics/plone-glossary versions dist-tags --json | node scripts/release/dist-tag.mjs <version>   # the dist-tag
git describe --exact-match --tags HEAD && git status --short   # the version, then nothing
git fetch origin && git merge-base --is-ancestor HEAD refs/remotes/origin/main && echo "on main"
node scripts/release/check-tree.mjs   # regular files and folders only: no symbolic link, no submodule
folder=$(mktemp -d) && corepack_home=$(mktemp -d)
env -i PATH="$PATH" HOME="$HOME" COREPACK_ENV_FILE=0 COREPACK_HOME="$corepack_home" node scripts/release/pack.mjs "$folder"
node scripts/release/check-tarball.mjs "$folder" <version>   # the number of files and the checksums, no error
(cd "$folder" && npm publish ./bluedynamics-plone-glossary-<version>.tgz --tag <dist-tag> --ignore-scripts)
```

- For a backport, the dist-tag command refuses the version and names the dist-tag of its line instead, such as `latest-1.0`; use that one.
- Do not run `pnpm publish` in the package folder. It runs `prepack` and `postpack` through a `PATH` that starts with `node_modules/.bin`, so an executable of a dependency named `sh` or `cp` would run with your rights and your npm login. `pack.mjs` packs as the release workflow does, with scripts off, and `check-tarball.mjs` checks the tarball as the workflow does.
- npm runs no script when it publishes a tarball; `--ignore-scripts` keeps it so. It reads `publishConfig` from the tarball's `package.json`, which the check allows only as `{ "access": "public" }`. npm asks for the second factor. `pnpm publish <tarball>` would check git and then run the same `npm publish`.
- The git lines check what `pnpm publish` checked, and more: a clean tree, HEAD at the tag, and HEAD on `main` as of the fetch.
- When `main` has moved on, publish from the tag: `git switch --detach <version>`, the same lines, then `git switch main`.
- While `npm view` still answers 404, wait, and do not publish a second time: the registry answers 409, "Cannot publish over previously staged version", which means that the first upload arrived.

## Writing

- Code, comments, commit messages, README, and documentation are in American English.
- User-visible strings are react-intl messages in `src/volto/messages.ts`. The package has them in English and German. After you change one, run `make i18n` and add the German translation in `locales/de`. The Aurora adapter's strings in `packages/plone-glossary-aurora/locales/` are generated from those po files, so a changed string or translation needs `make i18n` in both apps, `volto/` and `aurora/`.
- The documentation follows the Plone documentation style: MyST Markdown, one sentence per line, and every page belongs to exactly one Diátaxis type, `tutorials/`, `how-to-guides/`, `reference/`, or `concepts/`.
- The [`plone-doc-style`](https://github.com/plone/plone-doc-style-skill) skill is mandatory for every documentation task: planning, writing, editing, or reviewing a page under `docs/`. Install it before you start, its README describes how for each agent. If the skill is not available in your session, stop and have it installed. Do not work on the documentation without it.
- Do not use em dashes in prose. Use a comma or a new sentence.
- Do not cite labels of working notes, such as the rows of a review or the numbers of rulings, in code, tests, or documentation: a maintainer cannot look them up. Say the reason in words.
- The origin of the package stays named in `README.md` and `CONTRIBUTORS.md`. The license is MIT.
