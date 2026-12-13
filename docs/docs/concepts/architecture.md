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
Accessibility is a hard goal of the package, see {ref}`accessibility-goal`.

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

- `core` holds the matcher in plain TypeScript, which splits a text into plain parts and occurrences of terms.
- `react` holds the activation registry, the trigger, and the popover.
- `volto` holds the settings, the store, the loading of the terms, the Slate text leaf, and the views.

The package entry `src/index.ts` stands above the layers.
It registers their parts in Volto's configuration.

A layer imports only from the layers below it.
`core` imports nothing but its own modules.
`react` imports `core`, React, `react-dom`, `react-aria-components`, and `react-aria`.
It knows nothing of Volto, Redux, or react-intl.
`volto` imports both other layers and everything that Volto ships.
Test files are exempt from the rule.

```{mermaid}
:alt: The volto layer imports the react layer, the core layer, and Volto with the libraries it ships. The react layer imports the core layer, React, react-dom, react-aria-components, and react-aria. The core layer imports nothing outside itself.
:caption: The three layers. Each arrow points from a layer to a layer it may import. The boxes name what else a layer may import.

flowchart TB
    accTitle: The three layers and the direction of their imports
    accDescr: The volto layer imports the react layer, the core layer, and Volto with the libraries it ships. The react layer imports the core layer, React, react-dom, react-aria-components, and react-aria. The core layer imports nothing outside itself.
    volto["volto, which also imports Volto and what it ships"]
    react["react, which also imports React, react-dom, react-aria-components, and react-aria"]
    core["core, which imports nothing else"]
    volto --> react
    volto --> core
    react --> core
```

A lint rule enforces the direction.
ESLint's rule `no-restricted-imports` restricts the imports of the folders `core` and `react`.
The test `src/layers.test.ts` lints sample imports and checks that the rule rejects the forbidden ones and accepts the allowed ones.
`make lint` fails on a violation.
The continuous integration runs it.
One more rule has no tool behind it.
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
The settings, the store, the loading of the terms, the Slate text leaf, the routes, and the views belong to `volto`.
The registration in Volto's configuration belongs to the package entry `src/index.ts`.
The styles belong to `src/styles/glossary.css`.

The design expects Plone's next frontend to need a layer of its own in place of `volto`.
It expects that layer to reuse `core` and `react`.

(architecture-layers-cost)=

### What the layers cost

The `react` layer cannot read Volto's settings or the language of the page.
The `volto` layer has to hand over each of them, as props, as configuration of the registry, or through react-aria's `I18nProvider`.

In version 1, `core` and `react` are internal.
Nothing outside the package can use them on their own.
The design expects the separation to pay off once a layer for a second frontend exists.

A reader of the code follows one text through two components, `GlossaryText` in `volto` and `GlossaryTextView` in `react`.
The rule itself needs upkeep.
The lint configuration restricts the imports of each layer folder on its own.

The design weighed several published packages instead of one package with layers.
Two packages would have doubled the work of each release in version 1 without a benefit.
With enforced boundaries, the design expects a later split, or a layer for another frontend, to be a mechanical step.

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
Each text keeps its parts for as long as its matcher and its text stay the same.
A change of the content that leaves the terms as they are builds no new matcher and matches no text again.

The matcher builds at most one search expression per case rule.
One holds the terms that match their exact spelling.
The other holds all other terms.
A search per term would cost one pass over the text for each term.
A test checks that the matcher is at least twice as fast as one pass per term.
A single expression for both case rules would need features of regular expressions with unverified browser support.
The alternative would be a case conversion of the package's own.
{ref}`matching-rules-one-search` states the rule.

The package is built and tested for glossaries of up to about 1000 terms.
Within that size, a crafted set of many terms of several words that share their beginning can still make matching slow.
Ordinary glossaries are not affected.
The matcher keeps its design for version 1.
A larger glossary is outside the design, even before the matcher becomes the bottleneck.
The endpoint for tooltips sends every term of a navigation root with all its definitions in one answer.
Supporting several thousand terms would change the design of the matcher.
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

Both renders put a string into the same element, the wrapper `span.glossary-text`.
Every later change of the text happens inside elements that the package renders itself.
Only the popover lies elsewhere, in a portal at the end of `body`.
Under react-aria's `UNSAFE_PortalProvider` with a container element, the portal lies in that container instead.
The reason for the wrapper is that a script may replace the content of the element around the text, for example to truncate it.
React cannot replace nodes that such a script has already removed.
It can still change the wrapper, also after the script has taken it out of the page.
{ref}`limits-rewritten-text` describes what the reader sees then, and the cases the wrapper does not cover.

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
Its conditions concern the place of the occurrence on the page, such as inside a link or inside hidden content.
{ref}`components-activation` lists them.

A text component receives only its text.
Other components decide whether a teaser renders that text inside a link or whether a carousel hides its slide.
Only the rendered page shows the result.
For `matchOnlyFirstOccurrence`, the order of the document also fixes a bug of the old add-on.
Its first occurrence followed the order of its pass over the content data, in which the title and the description came last.

The design weighed three levels of rendering on the server:

1. Tooltips appear in the browser only.
2. The server marks the occurrences, and the browser loads the definitions.
   Every page would need the list of terms, which needs an extension or a filter in the backend.
3. The server renders everything.
   Every page would hold the whole glossary with all definitions.

The package takes the first level for version 1.
Tooltips add to a text that is readable without them.
They may appear after the page has loaded.
The glossary view is rendered on the server, described in {ref}`architecture-terms`.
Matching when the text is rendered leaves the second level possible later.

The cost is that the controls appear only after hydration and after the terms have arrived.
The server's HTML holds no tooltips.
Deciding in the browser also has limits, listed in {ref}`limits-design` and {ref}`limits-first-occurrence`.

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
A trigger inside content hidden with `aria-hidden` can still receive the focus.
It fails success criterion 4.1.2 of the Web Content Accessibility Guidelines (WCAG).
The package itself would create that failure.

The registry watches the page for such changes with one `MutationObserver` on the `body` element.
It notices added and removed content and the changes of attributes listed in {ref}`components-activation`.
It decides again at most once per animation frame.
The observer exists only while occurrences are registered.

Watching costs work on pages whose content changes a lot.
A modal dialog hides or shows a whole region of the page at once.
When that region holds many active triggers, the registry replaces all of them in one go.
On a long page, that takes a few frames.
The design weighed mounting the triggers in chunks over several frames and kept the simpler way.

The registry does not follow every change.
It does not follow a change of `class` or `id` that the selector in `tooltipRootSelector` depends on, see {ref}`limits-page-changes`.
{ref}`accessibility-hidden` explains why the registry follows attributes and leaves visibility aside.

(architecture-popover)=

## The trigger and the popover

The popover comes from react-aria-components.
Volto 19 loads that library on every page.
Plone's component library `@plone/components` depends on it as well.
The package adds no dependency for it.
The design expects both frontends to share the same popover.
The design weighed two alternatives.
Keeping the Semantic UI popup of the old add-on and making it reachable with the keyboard was the smallest step.
The design passed over it for two reasons.
It expects no Semantic UI in Plone's next frontend.
The accessibility of that popup would also stay handwork.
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
`@tooltip_terms` returns the terms below the object it is called on, each with its definitions.
These definitions have passed the backend's output filter.
`@glossary_terms` of a glossary returns its terms grouped by letter, with their variants and the addresses of their pages.
The definitions in its answer are the stored HTML, without the output filter.
The package keeps the terms for the tooltips and the terms of the glossary view in a slice each of Volto's store, `glossaryTooltipTerms` and `glossaryTerms`.

The package inserts as HTML only what the backend's output filter has passed.
Volto shows rich text fields the same way.
The REST API of Plone returns them after the output filter.
For one load, the glossary view makes two requests to its glossary.
It takes the list from `@glossary_terms` and the definitions from `@tooltip_terms`, joined by the title of each term.
Both requests belong to one action.
They share the mark of the latest request and the session, both described below.
If either request fails, the load fails.
The store keeps no definition from `@glossary_terms`.
The join has two costs.
Each load of the view makes a second request.
Its answer holds every title and variant of the glossary with the filtered definitions.
`@glossary_terms` has already sent the same definitions unfiltered.
The second cost is that `@tooltip_terms` lists definitions by title.
Terms with the same title share them, see {ref}`limits-shared-definitions`.
A filtered definition per term in `@glossary_terms` would avoid both costs.
It needs a change of the backend.

```{mermaid}
:alt: The terms go from the endpoint @tooltip_terms into Volto's store. GlossaryText reads them and renders each occurrence. The activation registry decides which occurrences become active. An active occurrence renders the trigger with its popover.
:caption: The path of the terms for the tooltips, from the backend to the trigger. The activation registry decides which occurrence becomes active.

flowchart TB
    accTitle: The path of the terms for the tooltips
    accDescr: The terms go from the endpoint @tooltip_terms into Volto's store. GlossaryText reads them and renders each occurrence. The activation registry decides which occurrences become active. An active occurrence renders the trigger with its popover.
    endpoint["@tooltip_terms"]
    store[("Volto's store")]
    text["GlossaryText"]
    registry["Activation registry"]
    occurrence["Occurrence"]
    trigger["Trigger and popover"]
    endpoint --> store
    store --> text
    text --> occurrence
    registry --> occurrence
    occurrence --> trigger
```

The loader is an app extra that Volto renders on every route.
On a path that gets tooltips, it requests the terms of the navigation root of the current content from `@tooltip_terms`.
The answer goes into the slice `glossaryTooltipTerms`.
Each `GlossaryText` reads the terms from there, matches its text with the matcher, and renders its occurrences as wrappers.
The definitions of a term go with its occurrence.
Each wrapper registers with the activation registry, which decides whether the occurrence becomes active.
An active occurrence renders the trigger with its popover.

The loader requests the terms again when the navigation root changes.
It also requests them after a successful write of content through Volto's actions in the same browser tab, and when the logged-in person changes.
{ref}`components-requests` lists the cases.

Terms belong to a navigation root.
On a multilingual site, each language folder is a navigation root.
A page gets only the terms of the glossaries below its own navigation root.
The old add-on also loaded the terms per navigation root.
The package shows no terms of another navigation root, also while the terms of a new navigation root are loading.
This holds when Volto requests the `navroot` API expander with the content, as its default configuration does.
A project without it makes every page count as the site root and gets the terms of all languages, see {ref}`limits-navroot-expander`.
Right after you add content, Volto shows the new content before it has loaded its navigation root.
With the expander, the loader waits for it.
A request for the site root would show the terms of all languages until the right ones arrive.

The old add-on requested the terms once per page load.
A term added in the same browser tab got no tooltip until the page loaded again.
In this package, a successful write marks the stored terms as out of date.
The loader and the glossary view then request them again.
While the terms of the same navigation root load again, the tooltips stay.
If that request fails, they stay as well.
Terms from before the write serve the reader better than no tooltips.
A failed request leaves the page readable, as on the first load.
There, a failed request means no tooltips and no error message.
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
A logged-in person may see every term that a reader who is not logged in sees.

The session rule also needs the browser's cache and any caching proxy to stay out of the way.
The backend can let caches keep its answers without telling logged-in requests apart.
`collective.glossary` 3.1.0 does so with `plone.app.caching`.
Version 3.2.0 keeps the answers to logged-in requests private.
The package also supports the versions before it.
A login without an `Authorization` header is not part of the `Vary` header of version 3.2.0.
A request for terms made while the reader is logged in therefore carries a query parameter whose value changes with every request.
No cache holds an answer for such an address.
A request without a login carries no such parameter.
Caches may keep its answer as the backend decides.
That is where a cache saves the backend work.
A request header could bypass caches as well.
From another origin, it needs a preflight request of cross-origin resource sharing (CORS).
Plone has no CORS policy of its own.
Every site whose API has an origin of its own would have to allow the header in its policy.
The development policy `plone.volto.cors`, which a site loads on purpose, does not allow it.
It allows `Accept`, `Authorization`, `Content-Type`, `X-Custom-Header`, and `Lock-Token`.

The terms of the glossary view take another path.
Its list of terms is the content of the page.
In the server's HTML, the list is readable without JavaScript and without waiting for a request.
The old add-on loaded the list in the browser only.
The design counts that as a defect.
On the server, the package loads the terms of a glossary together with its content, through Volto's `asyncPropsExtenders`.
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
The package is published as source, as Volto add-ons usually are.
It is written in TypeScript.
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
An API that is missing there fails the type check or the unit tests.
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

The package promises stability only for what this documentation names as public.
It stays free to restructure the layers in any release.
One occasion is version 2, for which the design expects a layer for Plone's next frontend in place of `volto`.
A project that imports a module of a layer by its path can break at such a change.
No new major version warns it.

(architecture-next)=

## Version 2 and Plone's next frontend

Support for Plone's next frontend is planned for version 2 of the package.
The layers are built for that step.
`core` and `react` know nothing of Volto.
The `react` layer shares react-aria-components with Plone's component library `@plone/components`.
