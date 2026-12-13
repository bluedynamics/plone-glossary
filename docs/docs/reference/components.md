---
myst:
  html_meta:
    "description": "The public API of plone-glossary, the GlossaryText component, the GlossaryTrigger registry component, the markup with its CSS classes, and the custom properties."
    "property=og:description": "The public API of plone-glossary, the GlossaryText component, the GlossaryTrigger registry component, the markup with its CSS classes, and the custom properties."
    "property=og:title": "Components and markup"
    "keywords": "Plone, Volto, glossary, GlossaryText, GlossaryTrigger, CSS, custom properties"
---

# Components and markup

This page describes what a project can use from `@bluedynamics/plone-glossary` in code and in styles.
It covers the public API, the components, the markup that the package renders, its CSS classes, and its custom properties.

(components-public-api)=

## Public API

A project may import the following from the package entry `@bluedynamics/plone-glossary`.

| Export | Kind | Purpose |
| --- | --- | --- |
| default export | function `applyConfig(config)` | The add-on configuration. Volto calls it when the package is in the project's list of add-ons. |
| `GlossaryText` | React component | Renders a text with glossary tooltips. See {ref}`components-glossarytext`. |
| `titleBlock` | function `(config) => config` | Optional view for the title block. See {ref}`settings-block-views`. |
| `descriptionBlock` | function `(config) => config` | Optional view for the description block. See {ref}`settings-block-views`. |
| `GlossaryTrigger` | React component | The package's trigger. A project renders it in its own trigger to add to it. See {ref}`components-wrap-trigger`. |
| `GlossaryTriggerProps` | TypeScript type | The props of a trigger. A project types its own trigger with it. See {ref}`components-trigger`. |
| `GlossaryTextProps` | TypeScript type | The props of `GlossaryText`. |
| `GlossarySettings` | TypeScript type | The settings under `config.settings.glossary`. A project types its configuration with it. See {doc}`settings`. |
| `TooltipRoute` | TypeScript type | One entry of the setting `tooltipRoutes`. See {ref}`settings-tooltiproutes`. |

The following parts are also public:

- the settings under `config.settings.glossary`, described in {doc}`settings`
- the registry component `GlossaryTrigger`, described in {ref}`components-trigger`
- the CSS classes and custom properties on this page

Everything else is internal, whatever import path reaches it.
This includes the modules under `src/core`, `src/react`, and `src/volto`, and the `index.ts` files of `src/core` and `src/react`.
It also includes the TypeScript types that the package entry does not export, and the Redux store keys `glossaryTooltipTerms` and `glossaryTerms`.
The package makes no promise to keep them stable.
{ref}`architecture-public` explains why the line between public and internal runs here.

(components-applyconfig)=

## What the add-on configuration registers

`applyConfig` changes the configuration as follows:

- It adds the reducers `glossaryTooltipTerms` and `glossaryTerms` to `config.addonReducers`.
- It fills in the defaults under `config.settings.glossary`.
- It puts its text leaf first in `config.settings.slate.leafs` under the key `text` and keeps the leafs of other add-ons.
- It appends a loader to `config.settings.appExtras` with `match: ''`, which loads the terms for tooltips from `@tooltip_terms` of the current navigation root.
- It appends an extender to `config.settings.asyncPropsExtenders`.
  On the server, the extender loads the terms of a glossary and their definitions for content of the type `Glossary`, see {ref}`components-views`.
- It registers views for the content types `Glossary` and `Term` in `config.views.contentTypesViews`.
- It registers the component `GlossaryTrigger`.
- It imports the package's stylesheet.

Applied twice, the configuration still holds one loader and one extender.

The text leaf returns the text unchanged when `volto-slate` serializes a value for storage.
The stored HTML is the same as without the package.
In the editor, the leaf passes its content through unchanged.

(components-requests)=

## When the terms are requested

The loader requests the terms for tooltips in the browser, on a path that gets tooltips:

- when the page has content, for the navigation root of that content
- when the navigation root of the content changes
- when the logged-in person changes, after a login or a logout
- after content was written in the same browser tab, on the current or the next path that gets tooltips

Right after you add content, Volto shows the new content before it has loaded its navigation root.
The loader waits until Volto has loaded it.
A project that does not ask Volto for the navigation root gets the terms of the site root, see {ref}`limits-navroot-expander`.

A write is one of the following actions of Volto, once it has succeeded:

- adding, editing, renaming, or deleting content
- pasting content that was copied or cut
- a workflow transition, such as publishing
- reverting content to an earlier version in its history
- undoing transactions in the undo control panel
- creating, applying, or removing a working copy

Moving an item to another position in its folder, sharing, locking, and linking translations are not writes.
A write that fails requests nothing.
While the terms of the same navigation root are requested again, the tooltips stay as they are.
If that request fails, the tooltips stay as well.

The terms belong to the person they were requested for.
After a logout, the page shows no tooltips from the terms of the logged-in person.
It hides them at once, before the terms for readers who are not logged in arrive.
After a login, the tooltips from the terms for readers who are not logged in stay until the terms of the logged-in person arrive.
After a login as another person, the terms of the first person are hidden at once.
A renewal of the login token keeps the terms and requests nothing.

The package takes the logged-in person from Volto's cookie `auth_token`, whose token Volto sends with every request from the browser.
Without that cookie, it takes the person from the login token in Volto's store.
A login or a logout in another tab of the same browser changes the cookie.
It does not change the store of this tab.
At the next navigation in this tab, Volto takes a new login into its store, or removes a login whose cookie is gone.
Volto keeps its login when the other tab logs in as another person.
The package notices that person from the cookie at the next change of Volto's store in this tab.
It treats the change like a login as another person in this tab.
{ref}`limits-other-tabs` describes the logins that the package does not notice.

The glossary view requests the terms of its glossary and their definitions in the browser:

- when the store holds no terms for this glossary
- when the logged-in person changes
- after content was written in the same browser tab

Each of these loads makes two requests, described in {ref}`components-views`.
The view hides the terms of a logged-in person at once after the logout.
While the requests run, the view shows no terms.
If either request fails, the view shows the button "Try again" next to its error message.
"Try again" makes both requests again.
{ref}`components-views` lists the messages of the view.

Without a write, navigation within one navigation root requests no terms for tooltips.
A change made elsewhere reaches an open page with its next request for the terms, for example when the page loads again.
See {ref}`limits-other-changes`.

Requests for terms made while the reader is logged in bypass caches.
Each of them carries the query parameter `glossary-uncached` with a value that changes with every request.
The reader counts as logged in when Volto's store holds a login token, or when the browser holds a cookie `auth_token` or `__ac`.
Requests without a login carry no such parameter.
The backend decides whether caches may keep their answers, see {ref}`limits-caches`.
The reason is that an editor must see their own change at once.
Terms of a logged-in session must also not come back from a cache after the logout.
{ref}`architecture-terms` explains how the terms reach the text and why the package requests them at these times.

(components-glossarytext)=

## `GlossaryText`

`GlossaryText` renders a text with glossary tooltips.
The package uses it for every Slate text.
A project uses it for other texts in its own views.

```jsx
import { GlossaryText } from '@bluedynamics/plone-glossary';

const CardDescription = ({ description }) => (
  <p className="card-description">
    <GlossaryText text={description} />
  </p>
);
```

| Prop | Type | Required | Description |
| --- | --- | --- | --- |
| `text` | `ReactNode` | yes | The text to render. Only a string gets tooltips. |

`GlossaryText` uses React hooks.
You must render it as an element, `<GlossaryText text={text} />`.
You must not call it as a function.

It behaves as follows:

- It renders a string inside a wrapper `span.glossary-text`, see {ref}`components-text`.
- A `text` of `null`, `undefined`, `true`, or `false` gets the empty wrapper, as an empty string does.
- Any other `text` that is not a string is rendered unchanged and gets no tooltips.
- In a string, each line break, `\n` or `\r\n`, becomes a `br` element.
  This includes a line break inside an occurrence of a term, inactive or active.
- The text is plain when there is no Redux store, as in the function `serializeNodesToHtml` of `volto-slate`.
- The text is plain on a path that gets no tooltips, see {ref}`settings-tooltiproutes`.
- The text is plain until the terms of the current content's navigation root are loaded.
  The package loads them in the browser, see {ref}`components-requests`.
  The server therefore renders plain text.
- Occurrences become tooltips in the browser only, under the conditions in {ref}`components-activation`.
- It renders the component that is registered as `GlossaryTrigger`.
- It renders inside react-aria's `I18nProvider` with Volto's current locale.
  Labels that react-aria-components adds, such as the popover's dismiss button, follow the language of the page.
- Backend URLs in the definitions become app URLs.

(components-trigger)=

## `GlossaryTrigger`

`GlossaryTrigger` is the name of the component in Volto's component registry that renders an active occurrence.
The package registers its own trigger under this name.
A project replaces it by registering its own component under the same name after the package's configuration.
For that order, the project's add-on must come after `@bluedynamics/plone-glossary` in the list of add-ons, or name it in its own `addons` list.
{doc}`/how-to-guides/replace-or-wrap-the-trigger` shows the registration.

Volto's registry types the component as `ComponentType` from `react`, without props.
With TypeScript's `strict` option, a component with required props therefore needs a cast, `component: MyTrigger as ComponentType`.
The package registers its own trigger with the same cast.

The component receives these props:

| Prop | Type | Description |
| --- | --- | --- |
| `text` | `string` | The visible text of the occurrence, as written on the page. It holds a line break, `\n` or `\r\n`, when the term spans one. The package's trigger uses it as its accessible name. |
| `term` | `string` | The term of the glossary entry, as the glossary spells it. The package's trigger uses it as the name of the dialog. |
| `definitions` | `string[]` | The definitions of the entry as HTML that the backend's output filter has passed, with backend URLs turned into app URLs. The list holds at least one definition. |
| `showTermHeading` | `boolean` | The value of the setting `mentionTermInTooltip`. |

A replacement must know these facts:

- The package renders the component only for an active occurrence, inside the wrapper `span.glossary-term`.
- The component replaces the text inside the wrapper.
  It must render `text`.
  Without it, the text of the occurrence disappears from the page.
- `text` holds a line break, `\n` or `\r\n`, when the term spans one.
  Rendered as it is, the break shows as a space.
  The package's trigger renders each line break as a `br` element.
  Its accessible name then has one space for each run of whitespace.
- The package's trigger inserts `definitions` into the page as HTML.
  The values of `definitions` have passed the backend's output filter.
  A replacement or a wrapper may insert them as HTML as well.
  A replacement or a wrapper must not insert HTML from any other source that way.
- The component gets none of the behavior of the package's trigger.
  This includes hover, focus handling, Escape, and the rule that at most one popover is open.
- The tests check that a registered replacement is rendered with these props.
  The tests check the behavior and accessibility of the package's own trigger, also when a wrapper renders it.
  They do not check the behavior and accessibility of a replacement that renders its own control.

(components-wrap-trigger)=

### The exported trigger

The package entry exports the package's trigger as `GlossaryTrigger`.
It is the package's component itself.
The package entry does not look it up in the registry.
A component that renders it and passes all props on keeps its behavior, described in {ref}`components-default-trigger`.
Such a wrapper can be registered under the name `GlossaryTrigger` without rendering itself.

The tests register a wrapper that renders the exported trigger and a decorative element with `aria-hidden="true"` after it.
They check that the trigger in the wrapper gets the focus with {kbd}`Tab`.
{kbd}`Enter` opens the popover and moves the focus into the dialog.
{kbd}`Escape` closes it and returns the focus to the trigger.
The check with axe-core finds no violation of the WCAG A and AA rules while the popover is closed or open.
{doc}`/how-to-guides/replace-or-wrap-the-trigger` shows such a wrapper.

(components-default-trigger)=

## Behavior of the package's trigger

The package's trigger behaves as follows:

- Its accessible name is the visible text of the occurrence.
  A line break in the text counts as a space in the name.
  The name of its dialog is the term.
- A press opens the popover, pins it, and moves the focus into the dialog.
  A press is a click, a tap, {kbd}`Enter`, {kbd}`Space`, or a click event that assistive technology sends.
  {kbd}`Space` does not scroll the page.
- A mouse or pen pointer that rests on the trigger opens the popover after 300 milliseconds.
  The focus stays where it is.
  A touch never opens the popover this way.
  A pointer that enters with a button held opens nothing.
- A popover opened by hover stays open while the pointer is on the trigger or the popover.
  It closes 200 milliseconds after the pointer has left both.
- A press on the trigger of a popover opened by hover pins it and moves the focus into the dialog.
  A press on the trigger of a pinned popover closes it.
  A press outside the trigger and the popover closes it.
- {kbd}`Escape` inside a pinned popover closes it and returns the focus to the trigger.
- {kbd}`Escape` closes a popover opened by hover wherever the focus is.
  The package then stops the key event and prevents its default action.
  An {kbd}`Escape` that ends a text composition is left alone.
- At most one popover is open on the page.
  Hovering another term does not replace a pinned popover.
- Scrolling the page closes the popover.
  Scrolling an element that contains the trigger also closes it.
  Scrolling a long definition inside the popover does not close it.
- Following a link to another page inside the app closes the popover.
- The trigger has `aria-expanded="true"` while its popover is open.
  Its `aria-controls` then points to the dialog.

{ref}`limits-double-click`, {ref}`limits-tab-in-popover`, {ref}`limits-page-down`, and {ref}`limits-activation-after-focus` describe the limits of the trigger and the popover.
{doc}`/concepts/accessibility` explains the reasons for this behavior.

(components-text)=

## Markup of a text

`GlossaryText` renders a string inside a wrapper `span` with the class `glossary-text`.
An empty string gets the empty wrapper.
So do `null`, `undefined`, `true`, and `false`, which React renders as nothing.
An element that holds `GlossaryText` with an empty text is therefore not `:empty`.
Any other `text`, such as an element, an array, or a number, gets no wrapper.

```html
<span class="glossary-text">The <span class="glossary-term">climate</span> of a region changes slowly.</span>
```

The wrapper is the same element on the server and in the browser.
It stays the same element when the terms arrive or go away, with or without a match.
It also stays when the text changes, as long as the text is a string or a value that React renders as nothing.
To style the text, select this element.
The package's stylesheet sets no rule on it.

The package adds, removes, and replaces nodes only inside elements that it renders itself.
This holds while the text of `GlossaryText` is a string or a value that React renders as nothing.
The exception is the popover, which react-aria-components renders in a portal, see {ref}`components-popover`.
In the element that holds `GlossaryText`, the package renders the wrapper once and leaves it there until `GlossaryText` goes away.
A text can change between a string and a value that passes through, such as a number or an element.
Such a change creates or removes the wrapper there.
A script that replaces the content of that element, such as `shave`, removes the wrapper.
The text there then loses its tooltips.
Apply such a script to the element that holds `GlossaryText`, never to the wrapper or to its content.
{ref}`limits-rewritten-text` describes what happens otherwise.
{ref}`architecture-browser` explains why the package renders the wrapper.

In a Slate text, `volto-slate` wraps the `span.glossary-text` of a text run in another `span`.
The `class` attribute of that `span` is empty unless the run has a style.
An empty text run or a run of only whitespace gets no `span.glossary-text`.
That markup exists only on the page and is not stored.

(components-occurrence)=

## Markup of an occurrence

Every occurrence of a term has a wrapper `span` with the class `glossary-term`.
The wrapper is the same element in both states.

An inactive occurrence holds its text:

```html
<span class="glossary-term">Klima</span>
```

An active occurrence gets the class `glossary-term--active` and holds the trigger:

```html
<span class="glossary-term glossary-term--active">
  <span role="button" tabindex="0" class="glossary-term__trigger" aria-expanded="false">Klima</span>
</span>
```

The trigger is a `span` with the role `button`.
The library react-aria-components adds further attributes to it, such as an `id`, and `aria-controls` while the popover is open.

A term that spans a line break keeps it as a `br` element in both states.
Inactive:

```html
<span class="glossary-term">Climate<br>Change</span>
```

Active:

```html
<span class="glossary-term glossary-term--active">
  <span role="button" tabindex="0" class="glossary-term__trigger" aria-label="Climate Change" aria-expanded="false">Climate<br>Change</span>
</span>
```

The trigger of such a term has an `aria-label`.
Its value is the text with one space for each run of whitespace.

(components-activation)=

## When an occurrence becomes active

An occurrence becomes active, and so a tooltip, when all of these conditions hold:

- The page runs in the browser.
  On the server, no occurrence is active.
- The occurrence is inside an element that matches `tooltipRootSelector`.
- The occurrence is not inside an interactive element.
  The interactive elements are `a[href]`, `button`, `summary`, `label`, and the roles `button`, `link`, `menuitem`, `tab`, `option`, `checkbox`, `switch`, `radio`, `menuitemcheckbox`, `menuitemradio`, and `treeitem`.
  An `a` element without `href` is not interactive.
- The occurrence is not inside an element with `data-glossary="off"`.
- The occurrence is not inside an element with `aria-hidden="true"` or `inert`.
- With `matchOnlyFirstOccurrence`, the occurrence is the first of its term that meets the other conditions.

The package follows changes of the page.
It notices content that is added or removed, and changes of the attributes `aria-hidden`, `inert`, `href`, `role`, and `data-glossary`.
It decides again at most once per animation frame.
{ref}`limits-page-changes` lists the changes it does not notice.
{ref}`accessibility-links` and {ref}`accessibility-hidden` explain why links, controls, and hidden content get no tooltips.
{ref}`architecture-registry` explains why one registry decides for the whole page.

(components-popover)=

## Markup of the popover

The popover is a `div` with the class `glossary-popover`.
The library react-aria-components renders it in a portal at the end of `body`.
Under react-aria's `UNSAFE_PortalProvider` with a container element, the portal lies in that container instead.
It holds a dialog, an element with the role `dialog` named after the term.
It also holds a visually hidden dismiss button that react-aria-components adds.

The dialog holds the following elements:

- With `mentionTermInTooltip`, a heading with the class `glossary-popover__heading` that shows the term.
- With one definition, a `div` with the class `glossary-popover__definition` that holds the definition's HTML.
- With several definitions, an `ol` with one `li` per definition, each with the class `glossary-popover__definition`.

(components-views)=

## Glossary and term views

The package registers views for the content types `Glossary` and `Term` of `collective.glossary`.

| Content type | View |
| --- | --- |
| `Glossary` | Title, description, letter navigation, and every term with its variants and definition, grouped by letter. |
| `Term` | Title, variants, definition, and a link "Back to glossary" to the glossary. |

The glossary view makes two requests to the glossary for one load:

- `@glossary_terms` gives the list: the letters, the titles, the variants, and the addresses of the term pages.
- `@tooltip_terms` gives the definitions, as HTML that the backend's output filter has passed.

The view joins them by the exact title of each term.
It does not use the definitions in the answer of `@glossary_terms`.
That endpoint returns them as stored, without the output filter.
Terms with the same title show the same definitions, see {ref}`limits-shared-definitions`.

On the server, the package loads the terms and their definitions together with the page.
The list is part of the server's HTML.
In the browser, the view loads them when the store holds none for this glossary.
It loads them again when the logged-in person changes and after a write in the same browser tab, see {ref}`components-requests`.
Each letter heading has the `id` `glossary-letter-` followed by the letter, for example `glossary-letter-K`.

Each term has a `div` with the class `definition`.
With one definition, the `div` holds its HTML.
With several definitions, the `div` holds an `ol` with one `li` per definition, in the backend's order, see {ref}`limits-shared-definitions`.
Without a definition, the `div` is empty.
The term view shows the definition of the term's own content.
That definition has passed the output filter as well.

The glossary view shows these messages in a status region:

| Situation | Message in English |
| --- | --- |
| The terms could not be loaded. | "The glossary terms could not be loaded." with a button "Try again" |
| A retry is loading. | "Loading the glossary terms…" |
| A retry succeeded. | "The glossary terms have been loaded." |
| The glossary has no terms. | "This glossary has no terms yet." |

The texts of the views exist in English and German.
In other languages, the views show the English texts.

(components-classes)=

## CSS classes

The package renders these classes.
Its stylesheet sets rules only on its own classes.

| Class | Element |
| --- | --- |
| `glossary-text` | The wrapper of a text that `GlossaryText` renders, see {ref}`components-text`. |
| `glossary-term` | The wrapper of every occurrence. |
| `glossary-term--active` | The wrapper of an active occurrence, in addition to `glossary-term`. |
| `glossary-term__trigger` | The trigger inside an active wrapper. |
| `glossary-popover` | The popover. |
| `glossary-popover__heading` | The heading with the term in the popover. |
| `glossary-popover__definition` | One definition in the popover. |
| `glossary-view` | The outer element of the glossary view. |
| `glossary-alphabet` | The letter navigation of the glossary view. |
| `matched` | A letter with terms in the letter navigation, a link. |
| `unmatched` | A letter without terms in the letter navigation. |
| `glossary` | The section with the terms in the glossary view. |
| `glossary-status` | The status region of the glossary view. |
| `glossary-retry` | The button "Try again" in the glossary view. |
| `glossary-letter` | The group of one letter in the glossary view. |
| `term` | One term in the glossary view. |
| `variants` | The variants of a term, in both views. |
| `definition` | The definitions of a term in the glossary view, the definition in the term view. |
| `term-view` | The outer element of the term view. |
| `glossary-back` | The link back to the glossary in the term view. |

The stylesheet gives the elements this appearance:

- The trigger stays inline, inherits the typography and color of its text, and has an underline.
- A trigger with keyboard focus has an outline of 2 pixels in the current text color.
  Volto's default theme Pastanaga replaces it with its own focus style for every element with keyboard focus.
  That style is a black outline with a white ring, both marked `!important`.
- The popover is at most `24rem` wide and never wider than the viewport minus `2rem`.
  Up to that width, it is as wide as its content, also in a page that is scrolled sideways.
- The popover has a white background `#fff`, text in `#1a1a1a`, a border of 1 pixel in `#767676`, and a shadow.
  The text has a contrast of 17.40:1 against the background, the border 4.54:1.
  The package has no custom properties for these colors.
  {doc}`/how-to-guides/style-the-tooltips` shows how a project overrides them.
- The letters without terms in the letter navigation of the glossary view have the color `#595959`.
  On a white background, their contrast is 7.00:1.
- A long definition scrolls up and down inside the popover.
  The popover never scrolls sideways.
- The popover, and the `div` with the class `definition` in the glossary view and in the term view, hold the definitions inside them.
  They have the CSS property `contain: paint`.
  Positioned and fixed elements of a definition are placed inside this container.
  Nothing of a definition shows outside the container, and a `z-index` in a definition applies only inside it.
- A definition is made to fit its container and never scrolls sideways.
  Long words and the text in table cells break where they must, also in a cell with the attribute `nowrap`.
  The lines of a `pre` element wrap.
  A table that fits keeps its own width.
- Images, videos, and canvases shrink to the width of the container.
  An image keeps its proportions when its natural size, its attributes `width` and `height`, or an inline style with only a width set its size.
  An image whose height an inline style sets keeps that height.
  Only its width shrinks.
- Content that cannot shrink to the width of the container is cut off at its edge.
  The part beyond the edge cannot be reached.
  {ref}`limits-wide-content` says which content that is and what editors can do about it.
- In the glossary view and in the term view, the container has a padding of `0.5rem` and a negative margin of the same size.
  A focus outline at the edge of the container stays visible.
  Where a definition follows the heading of its term or its variants, the top margin of its first element is dropped.
  The definition starts where it would start without the container.
- The container is a stacking context, painted like a positioned element with a `z-index` of `0`.
  A control of the page that overlaps a definition, such as a sticky header, needs a positive `z-index` to stay above it.
- The printed page leaves out an open popover.
- The trigger and the popover have no animation and no transition.

(components-custom-properties)=

## Custom properties

| Property | Default | Effect |
| --- | --- | --- |
| `--glossary-term-underline-color` | `currentcolor` | The color of the trigger's underline. |
| `--glossary-term-underline-style` | `dotted` | The style of the trigger's underline, a value of `text-decoration-style`. |
| `--glossary-popover-max-width` | `24rem` | The maximum width of the popover. The popover is never wider than the viewport minus `2rem`. |

Set the underline properties on `:root` or on any ancestor of the text.
The popover renders at the end of `body` or in a container inside it, see {ref}`components-popover`.
Set `--glossary-popover-max-width` on `:root` or on `body`.

```css
:root {
  --glossary-term-underline-color: #0b5394;
  --glossary-popover-max-width: 30rem;
}
```
