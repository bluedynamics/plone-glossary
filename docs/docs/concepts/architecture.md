---
myst:
  html_meta:
    "description": "How plone-glossary is built from three layers, why it matches terms when text is rendered, how the terms reach the text, and what each choice costs."
    "property=og:description": "How plone-glossary is built from three layers, why it matches terms when text is rendered, how the terms reach the text, and what each choice costs."
    "property=og:title": "Architecture of the package"
    "keywords": "Plone, Volto, glossary, architecture, layers, react-aria-components"
---

# Architecture of the package

This page explains how `@bluedynamics/plone-glossary` is built and why.
It describes the three layers of the source and the path of the terms from the backend to the text.
For each choice, it names the alternatives that the design weighed and what the choice costs.

(architecture-forces)=

## What shapes the design

Four requirements shape the package.

Terms can occur in any text of a page.
A term can stand in a paragraph, a heading, a table cell, a nested block, or a block that a project or another add-on brings.
The package must not depend on knowing the data of each block.

A tooltip must be operable by everyone.
Accessibility is a hard goal of the package.
Its yardstick is version 2.2 of the Web Content Accessibility Guidelines (WCAG) at level AA.
No function may be reachable with the mouse only.
{doc}`accessibility` explains what this means for the tooltips.

A faulty term or a failed request must never break a page.
At worst, the page stays readable and shows no tooltips.

A second frontend for Plone is coming.
The name of the package says Plone instead of Volto so that the package can serve Plone's next frontend later.
Version 1 targets Volto 19.
Nothing in it may block that step.

When two of these requirements conflict, accessibility comes first and the readable page second.

(architecture-layers)=

## Three layers

The source of the package has three layers, each in its own folder under `src/`.

- `core` holds the matcher in plain TypeScript, which splits a text into plain parts and matches.
- `react` holds the activation registry, the trigger, and the popover.
- `volto` holds the settings, the store, the loading of the terms, the Slate text leaf, and the views.

The package entry `src/index.ts` stands above the layers.
It registers their parts in Volto's configuration.

A layer imports only from the layers below it.
`core` imports nothing but its own modules.
`react` imports `core`, React, `react-dom`, and `react-aria-components`.
It knows nothing of Volto, Redux, or react-intl.
`volto` imports both other layers and everything that Volto ships.
Test files are exempt from the rule.

```{mermaid}
:alt: The volto layer imports the react layer, the core layer, and Volto. The react layer imports the core layer, React, and react-aria-components. The core layer imports nothing outside itself.
:caption: The three layers. Each arrow points from a layer to what it may import.

flowchart TB
    accTitle: The three layers and the direction of their imports
    accDescr: The volto layer imports the react layer, the core layer, and Volto. The react layer imports the core layer, React, and react-aria-components. The core layer imports nothing outside itself.
    volto["volto: settings, store, loading, Slate text leaf, views"]
    react["react: activation registry, trigger, popover"]
    core["core: matcher"]
    volto_libs["Volto and the libraries it ships"]
    react_libs["React and react-aria-components"]
    volto --> react
    volto --> core
    react --> core
    volto --> volto_libs
    react --> react_libs
```

A lint rule enforces the direction.
ESLint's rule `no-restricted-imports` restricts the imports of the folders `core` and `react`.
The test `src/layers.test.ts` lints sample imports and checks that the rule rejects the forbidden ones and accepts the allowed ones.
`make lint` fails on a violation.
The continuous integration runs it.
Code in `core` and `react` must also be valid under React 19.

(architecture-layers-gain)=

### What the layers give

The matcher can be tested alone, as a plain function that takes terms and a text.
Its tests need no React and no DOM.
The coverage threshold for `core` is every line and every branch.
The registry, the trigger, and the popover can be tested with React alone, without a Volto store.

A change has an obvious place.
How terms are found belongs to `core`.
Which occurrences become active, and how the trigger and the popover behave, belongs to `react`.
Everything that touches Volto's configuration, its store, its routes, or its views belongs to `volto`.

Support for Plone's next frontend needs a layer of its own in place of `volto`.
It can reuse `core` and `react`.

(architecture-layers-cost)=

### What the layers cost

The `react` layer cannot read Volto's settings or the language of the page.
The `volto` layer hands them over.
The loader passes `matchOnlyFirstOccurrence` and `tooltipRootSelector` to the registry.
`GlossaryText` passes the matcher, the setting `mentionTermInTooltip`, and the registered trigger to the text component of the `react` layer.
It also renders the text inside react-aria's `I18nProvider` with Volto's current locale.
Without it, the popover's hidden dismiss button would take its label from the language of the browser instead of the page.

A reader of the code follows one text through two components, `GlossaryText` in `volto` and `GlossaryTextView` in `react`.
The rule itself needs upkeep.
The lint configuration restricts the imports of each layer folder on its own.

The design weighed several published packages instead of one package with layers.
Two packages would have doubled the work of each release in version 1 without a benefit.
With enforced boundaries, a later split, or a layer for another frontend, is a mechanical step.

(architecture-render)=

## Matching when text is rendered

The old add-on, `@rohberg/volto-slate-glossary`, prepared its tooltips in advance.
In the browser, it walked through the blocks of the content.
It knew the data structure of each block type and computed the tooltips for every text it found.
It kept them in a global store, under a hash of each text.
The text component of a block then looked up its text there.
A block with text fields of its own needed two changes: a field rule in the add-on and the text component in the block's view.

This package matches terms when a text is rendered.
Its text leaf for `volto-slate` renders each Slate text run of a page through `GlossaryText`, which looks for terms in it.
A project's own block renders its other texts through `GlossaryText` as well.

The design weighed three ways:

Prepare in advance, as the old add-on did, with a registry of field rules per block type
: Two changes per block remain.
  When the text that the pass reads differs from the rendered text, the tooltip is missing without any sign.
  The knowledge of blocks is specific to Volto and of no use to another frontend.
  The order of the pass is not the order on the page.

Match when the text is rendered
: Each block needs one change at most.
  Slate text gets tooltips without any change, also in nested blocks.
  The package needs no knowledge of block data and no global store of text hashes.
  The matcher is a pure function that another frontend can reuse.
  The cost is that the rule for the first occurrence needs a decision across the whole page, described in {ref}`architecture-registry`.

Change the finished page in the browser
: Blocks need no change at all.
  The package would change elements that React owns.
  The next render of React would break the change.
  The design rejected this way.

The design chose the second way.

The price is matching on every render.
The package builds one matcher per list of terms and case setting and keeps it in a cache.
While the terms apply, the store returns the same list.
A change of the content that leaves the terms as they are renders no text again.
Each text keeps its parts for as long as its matcher and its text stay the same.

The matcher builds at most one search expression per case rule.
One holds the terms that match their exact spelling.
The other holds all other terms.
A search per term would cost one pass over the text for each term.
A test checks that the matcher is at least twice as fast as one pass per term.
A single expression for both case rules would need features of regular expressions with unverified browser support.
The alternative would be a case conversion of the package's own.
{ref}`matching-rules-one-search` states the rule.

The package is built and tested for glossaries of up to about 1000 terms.
The endpoint for tooltips sends every term on every page.
A glossary of several thousand terms is outside the design, even before the matcher becomes the bottleneck.
Supporting such sizes would change the design of the matcher.
{ref}`limits-size` gives the measurements.

Matching in the text leaf has a limit of its own.
A text leaf knows only its own text run.
A word that formatting splits into two runs is not found as a whole, see {ref}`limits-formatting`.

The text leaf never changes stored content.
When `volto-slate` serializes a value for storage, the leaf returns its text unchanged.
In the editor, it passes its content through.
An add-on must not change what every rich text field of a site stores.

(architecture-browser)=

## The server renders text, the browser adds the controls

The server renders the text of a page without tooltips.
The loader requests the terms for tooltips in the browser, after the page has loaded.
Until they arrive, `GlossaryText` renders plain text.
When they arrive, it renders again with the matcher.

Each occurrence first renders as a wrapper `span.glossary-term` around its text.
After it is mounted, it registers the wrapper with the activation registry.
The registry decides which wrappers become active.
An active wrapper renders the trigger, described in {ref}`components-occurrence`.

The `react` layer renders an occurrence on the server in the same way, as the inactive wrapper.
A unit test renders on the server and checks that the markup is the plain wrapper without a button.
The browser's first render produces the same markup.
Hydration finds no mismatch.
The old add-on rendered different markup on the server and in the browser, a bug that this test now guards against.

The decision about an occurrence needs the rendered page.
An occurrence becomes active only under these conditions:

- It is inside the element that `tooltipRootSelector` selects, the `main` element by default.
- It is not inside a link or another interactive element.
- It is not inside content marked with `aria-hidden="true"`, `inert`, or `data-glossary="off"`.
- With `matchOnlyFirstOccurrence`, it is the first occurrence of its term in the order of the document.

A text component receives only its text.
Other components decide whether a teaser renders that text inside a link or whether a carousel hides its slide.
Only the rendered page shows the result.
The order of the document also fixes a bug of the old add-on.
Its first occurrence followed the order of its pass over the content data, in which the title and the description came last.

The design weighed three levels of rendering on the server:

1. Tooltips appear in the browser only.
2. The server marks the occurrences, and the browser loads the definitions.
   Every page would need the list of terms, which needs an extension or a filter in the backend.
3. The server renders everything.
   Every page would hold the whole glossary with all definitions.

The package takes the first level.
It renders the glossary view itself on the server, described in {ref}`architecture-terms`.
Matching when the text is rendered leaves the second level possible later.

The cost is that the controls appear only after hydration and after the terms have arrived.
The server's HTML holds no tooltips.
Deciding in the browser also has limits, listed in {ref}`limits-where` and {ref}`limits-first-occurrence`.

(architecture-registry)=

## One registry decides

One activation registry serves the whole app.
Every occurrence registers its wrapper with the key of its term.
The registry computes which wrappers are active and notifies the occurrences.
Registrations within one commit of React collapse into one computation.

Each occurrence could check its own ancestors.
The rule for the first occurrence cannot work that way.
It compares the occurrences of one term across the whole page.
Matching when the text is rendered needs one place that sees every occurrence.
The registry is that place.
All conditions live there together.

The page changes after the occurrences are mounted.
A carousel sets `aria-hidden` or `inert` on its inactive slides.
A modal dialog hides the page behind it.
Content loads later.
Other code can move an element into a link.
A trigger inside content hidden with `aria-hidden` can still receive the focus and fails WCAG success criterion 4.1.2.
The package itself would create that failure.

The registry watches the page for such changes with one `MutationObserver` on the `body` element.
It notices added and removed content and changes of the attributes `aria-hidden`, `inert`, `href`, `role`, and `data-glossary`.
It decides again at most once per animation frame.
The observer exists only while occurrences are registered.

Watching costs work on pages whose content changes a lot.
In the project's measurement, showing a region with 300 active triggers again took a median of about 50 milliseconds in Firefox and 35 in Chromium.
The time includes waiting for up to two frames.
The case arises only when such a region is hidden or shown as a whole, as a modal dialog does.
The design weighed mounting the triggers in chunks over several frames and kept the simpler way.

The registry does not follow every change.
It does not follow a change of `class` or `id` that the selector in `tooltipRootSelector` depends on, see {ref}`limits-page-changes`.
{ref}`accessibility-hidden` explains why the registry follows attributes and leaves visibility aside.

(architecture-popover)=

## The trigger and the popover

The popover comes from react-aria-components.
Volto 19 loads that library on every page.
Plone's next frontend builds on it as well.
The package adds no dependency for it.
Both frontends can share the same popover.
The design weighed two alternatives.
Keeping the Semantic UI popup of the old add-on and making it reachable with the keyboard was the smallest step.
Plone's next frontend has no Semantic UI.
The accessibility of that popup would stay handwork.
The native HTML popover needs no library.
Its position depends on CSS anchor positioning.
Opening on hover would still need JavaScript.
With react-aria-components, opening on hover is the package's own code.
The trigger is a `span` with the role of a button.
{ref}`accessibility-span` explains why.
{doc}`accessibility` explains the behavior of both for keyboard, touch, and screen reader users.

(architecture-terms)=

## How the terms reach the text

The backend add-on `collective.glossary` provides two endpoints.
`@tooltip_terms` of a navigation root returns the terms for the tooltips.
`@glossary_terms` of a glossary returns the terms for the glossary view.
The package keeps each answer in a slice of its own in Volto's store, `glossaryTooltipTerms` and `glossaryTerms`.

```{mermaid}
:alt: The loader requests the terms from the endpoint @tooltip_terms of the navigation root and puts them into the store slice glossaryTooltipTerms. GlossaryText reads them and matches its text with the matcher. Its occurrences register with the activation registry. The registry activates an occurrence, which then renders the trigger and the popover.
:caption: The path of the terms for the tooltips, from the backend to an active occurrence.
:config: {"flowchart": {"wrappingWidth": 400, "rankSpacing": 25}}

flowchart TB
    accTitle: The path of the terms for the tooltips
    accDescr: The loader requests the terms from the endpoint @tooltip_terms of the navigation root and puts them into the store slice glossaryTooltipTerms. GlossaryText reads them and matches its text with the matcher. Its occurrences register with the activation registry. The registry activates an occurrence, which then renders the trigger and the popover.
    endpoint["@tooltip_terms of the navigation root"]
    store[("Store slice glossaryTooltipTerms")]
    text["GlossaryText with the matcher"]
    registry["Activation registry"]
    trigger["Active occurrence with trigger and popover"]
    endpoint -->|requested by the loader| store
    store --> text
    text -->|occurrences register| registry
    registry -->|activates| trigger
```

The loader is an app extra that Volto renders on every route.
On a path that gets tooltips, it requests the terms of the navigation root of the current content from `@tooltip_terms`.
The answer goes into the slice `glossaryTooltipTerms`.
Each `GlossaryText` reads the terms from there, matches its text with the matcher, and renders its occurrences as wrappers.
Each wrapper registers with the activation registry.
The registry activates a wrapper.
The active occurrence then renders the trigger with its popover.

The loader requests the terms again when the navigation root changes.
It also requests them after a successful write of content through Volto's actions in the same browser tab, and when the logged-in person changes.
{ref}`components-requests` lists the cases.

Terms belong to a navigation root.
On a multilingual site, each language folder is a navigation root.
A page gets only the terms of the glossaries below its own navigation root.
The old add-on also loaded the terms per navigation root.
Terms of another navigation root are never shown.
This holds also while the terms of a new navigation root are loading.
Right after you add content, Volto shows the new content before it has loaded its navigation root.
The loader waits for it.
A request for the site root would show the terms of all languages until the right ones arrive.

The old add-on requested the terms once per page load.
A term added in the same browser tab got no tooltip until the page loaded again.
In this package, a successful write marks the stored terms as out of date.
The loader and the glossary view then request them again.
While the terms of the same navigation root load again, the tooltips stay.
If that request fails, they stay as well.
Changes made elsewhere reach an open page only with its next request, see {ref}`limits-other-changes`.

Only the answer to the latest request counts.
Every request carries a mark of its own.
A slice accepts only the answer that carries the mark of its latest request.
A slow answer for an earlier navigation root could otherwise replace the current terms.
Comparing the navigation root alone is not enough.
The reader can leave a navigation root and come back while an old request is still open.
An answer to a request for an earlier session must not count either.

Terms belong to the session in which they were requested.
The backend returns terms by their review state.
A logged-in person can see terms that are not published yet.
Such terms must not stay visible after a logout.
The package compares the session of the stored terms with the current one in the store.
It does not rely on a list of login and logout actions.
The comparison also covers an expired session and a login through another add-on.
The session is the user id in the login token, which the package reads without a library.
A renewed token keeps the same user id and the same terms.
Terms requested without a login may stay after a login until the new terms arrive.

The terms of the glossary view take another path.
Rendering the glossary view on the server is a goal of the design.
The old add-on loaded the list of terms in the browser only.
On the server, the package loads the terms of a glossary together with its content, through Volto's `asyncPropsExtenders`.
The list is part of the server's HTML.
The acceptance tests fetch the page without JavaScript and find the terms in it.
In the browser, the extender does nothing.
During navigation in the browser, Volto's store still holds the content of the previous page while the route has already changed.
The extender would request the terms for the wrong page.
In the browser, the glossary view loads its terms itself when the store holds none for its glossary.

(architecture-dependencies)=

## No dependencies of its own

The package has no `dependencies` of its own.
Every library it imports is a peer dependency.
Volto 19.5.1 ships each of them.
The package is published as TypeScript source, as Volto add-ons usually are.
The build of the project compiles it.

Few dependencies is one of the project's priorities.
The design counts a new runtime dependency that Volto does not already bring as a failure.
The old add-on imported `jotai`, `uuid`, `jwt-decode`, `lodash`, and `semantic-ui-react`.
This package imports none of them.
It prefers a few lines of its own code to a new dependency.
The reading of the login token, described in {ref}`architecture-terms`, is one example.

Volto 19.5.1 is the floor.
The ranges of the peer dependencies follow that version.
The package uses only APIs that exist there.
The continuous integration runs the unit tests and the type check against Volto 19.5.1.
An API that is missing there fails the tests.
The price is that a newer API of a library waits until the floor moves.

A project brings the libraries through Volto.
Any Volto from 19.5.1 up to, but not including, 20 has them.
{ref}`compatibility-frontend` lists the ranges.

(architecture-public)=

## Public and internal

The public part of the package is what a project needs for the documented ways to use it.
A project configures the package, renders text with tooltips in its own block, and switches on the optional block views.
It replaces or wraps the trigger and styles the tooltips.
{ref}`components-public-api` lists the exports, the settings, the registry name, the CSS classes, and the custom properties.
Everything else is internal, including the modules of the three layers and the keys in the store.

The package entry exports the trigger and the type of its props for two reasons.
A replacement trigger written in TypeScript needs the props type.
A project that only wants to add to the trigger can wrap the package's trigger.
The wrapper keeps the tested behavior of that trigger.
A rewrite would have to rebuild hover, focus handling, {kbd}`Escape`, and one open popover at a time.

The package has no map of `exports` in its `package.json`.
Volto maps the name of an add-on to the folder of its `main` file, for this package `src`.
That mapping bypasses such a map.
Any import path still reaches the internal modules.
The line between public and internal is a promise of this documentation.

(architecture-next)=

## Version 2 and Plone's next frontend

Support for Plone's next frontend is planned for version 2 of the package.
The layers are built for that step.
`core` and `react` know nothing of Volto.
The next frontend builds on react-aria-components as well.
