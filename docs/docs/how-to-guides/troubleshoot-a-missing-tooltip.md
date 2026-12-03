---
myst:
  html_meta:
    "description": "How to find out why a glossary term on a page has no tooltip from plone-glossary, from the most likely cause to the least likely."
    "property=og:description": "How to find out why a glossary term on a page has no tooltip from plone-glossary, from the most likely cause to the least likely."
    "property=og:title": "Find out why a term has no tooltip"
    "keywords": "Plone, Volto, glossary, troubleshooting, tooltip, tooltip_terms"
---

# Find out why a term has no tooltip

This guide shows you how to find out why a term on a page has no tooltip.
Work through the sections in order, from the most likely cause to the least likely.
Each section says how to check the cause and what to do about it.

(trouble-inspect)=

## Look at the word in the developer tools

Open the page in your browser.
Open the developer tools of your browser with {kbd}`F12`, or with {kbd}`Cmd+Option+I` on macOS.
In the panel {guilabel}`Elements` or {guilabel}`Inspector`, search for the word with {kbd}`Ctrl+F`, or {kbd}`Cmd+F` on macOS.
You can also right-click the word and choose {guilabel}`Inspect`.
The elements around the word tell you where to look further:

- A `span` with the classes `glossary-term` and `glossary-term--active` holds the word.
  The word has a tooltip.
  If you cannot see its underline, check the styles of your theme, see {doc}`style-the-tooltips`.
- A `span` with the class `glossary-term` holds the word, without the class `glossary-term--active`.
  The package found the term.
  The place of the word on the page keeps it plain text.
  See {ref}`trouble-control` and the sections after it.
- A `span` with the class `glossary-text` holds the word, but no `span.glossary-term`.
  The package did not find the term in this text.
  Start with {ref}`trouble-visible`.
- No `span` with the class `glossary-text` holds the word.
  The text does not go through the package.
  See {ref}`trouble-not-rendered`.

(trouble-visible)=

## The term is not published or not visible to the reader

A reader who is not logged in gets only the terms that are published.
A logged-in reader gets the terms that they may view.

To check, open the {guilabel}`Network` panel of the developer tools and reload the page.
Filter the requests for `tooltip_terms`.
Select the request and look at its response.
Its key `items` lists every title and every variant of the terms under `term`, each with its definitions under `definition`.
If the term is missing there, the backend did not send it to this reader.
If the term is there with an empty definition, see {ref}`trouble-definition`.
If the request answers with the status `404`, see {ref}`trouble-backend`.

To fix it, publish the glossary and the term.

(trouble-definition)=

## The term has no definition

A term without a definition gets no tooltip.

To check, find the term in the response of the request for `tooltip_terms`.
Its list under `definition` holds only empty text.

To fix it, write a definition for the term.
{ref}`matching-rules-dropped` lists the terms that the package leaves out.

(trouble-newer)=

## The term is newer than the page

The package requests the terms when a page of a navigation root loads.
It requests them again after a change of content in the same browser tab.
It does not notice a term that someone added in another tab, in another browser, or directly in the backend.

To check, reload the page.

There is nothing to fix.
{ref}`limits-other-changes` lists the changes that reach an open page only with its next request for the terms.

(trouble-navroot)=

## The term is in another navigation root

The package requests the terms of the navigation root of the page only.
On a multilingual site, each language folder is a navigation root.
A subsite can be a navigation root of its own.
A glossary in `/de` gives no tooltips to a page in `/en`.
A page inside a subsite gets only the terms of the glossaries inside the subsite.

To check, look at the address of the request for `tooltip_terms` in the {guilabel}`Network` panel.
Its path ends with the navigation root of the page and `/@tooltip_terms`, such as `/++api++/en/@tooltip_terms`.
The glossary with the term must be inside that navigation root.

To fix it, add a glossary with the term to the navigation root of the page, such as its language folder or its subsite.

(trouble-not-rendered)=

## The text does not go through the package

The package adds tooltips to Slate text, the rich text of Volto's text blocks.
It also adds them to text that a view renders through the component `GlossaryText`.
Other text gets no tooltips.
Examples are the following texts:

- the title and the description of a page without the package's optional block views
- the titles and descriptions in Volto's teaser and listing blocks
- the texts of the edit form

Volto's teaser and listing blocks render these texts inside a link.
A text inside a link gets no tooltip, also through `GlossaryText`, see {ref}`trouble-control`.

To check, look for a `span` with the class `glossary-text` around the word in the developer tools.
Without it, the text does not go through the package.

To fix it, switch on the optional views for the title and the description, see {ref}`area-title-description`.
For a block of your own, render its text through `GlossaryText`, see {doc}`add-tooltips-to-a-block`.
A script that rewrites the text also removes this element, see {ref}`trouble-rewritten`.

(trouble-routes)=

## The route gets no tooltips

The package shows tooltips only on the routes in the setting `tooltipRoutes`.
It also shows none on the routes of Volto's editing interface, such as the edit form and the paths ending in `/contents`.
Volto also counts a content path as editing interface when it contains the name of an editing route, such as `/de/sharing-economy`.

To check, look for a request for `tooltip_terms` in the {guilabel}`Network` panel after you reload the page.
On a route without tooltips, the package sends none.
Then compare the path of the page with `tooltipRoutes` in the configuration of your project.

To fix it, add the route to `tooltipRoutes`, see {doc}`limit-tooltips-to-routes`.
{ref}`limits-cms-route-names` describes the paths that Volto counts as editing interface.

(trouble-control)=

## The text is inside a link, a button, or another control

A term inside a link or another control gets no tooltip.

To check, look at the ancestors of the `span.glossary-term` in the developer tools.
One of them is a link with an `href`, a `button`, or another control.
{ref}`components-activation` lists the elements and roles that count as controls.

To keep tooltips in a card of your own, follow {doc}`tooltips-in-cards`.
Otherwise, the term stays plain text.

(trouble-hidden)=

## The text is hidden or excluded

A term inside an element with `aria-hidden="true"`, `inert`, or `data-glossary="off"` gets no tooltip.
Accordions, carousels, and modal dialogs can mark the content that they hide this way.

To check, look for these attributes on the ancestors of the `span.glossary-term` in the developer tools.

To fix it, open the panel or the slide that holds the term.
The package follows the change and shows the tooltip.
If your project set `data-glossary="off"` on purpose, the term stays plain text, see {ref}`area-exclude`.

(trouble-root-selector)=

## The text is outside the area of tooltips

The package shows tooltips only inside the elements that the setting `tooltipRootSelector` selects, `main` by default.

To check, look at the ancestors of the `span.glossary-term` in the developer tools.
None of them matches the selector.

To fix it, change the selector as {ref}`area-root` shows.

(trouble-spelling)=

## The text has another form of the term

A term matches only as a whole word, in its own spelling or in one of its variants.
A plural or another inflected form matches only when the term lists it as a variant.

To check, compare the word on the page with the entries under `term` in the response of the request for `tooltip_terms`.
{doc}`/reference/matching-rules` describes which differences in spelling still match.

To fix it, add the form as a variant of the term.
A word that formatting splits, such as a word with one bold part, is not found as a whole, see {ref}`limits-formatting`.

(trouble-long)=

## The term is longer than 100 characters

A term or a variant that is longer than 100 characters gets no tooltip.
The glossary view still shows it.

To check, count the characters of the title or the variant.
{ref}`matching-rules-dropped` says how the package counts them.

To fix it, shorten the term, or add a shorter variant.

(trouble-first)=

## Only the first occurrence gets a tooltip

With the setting `matchOnlyFirstOccurrence`, only the first occurrence of each term on the page gets a tooltip.
The first occurrence can also be in content that is hidden by CSS, such as a collapsed panel.

To check, look for `matchOnlyFirstOccurrence: true` in the configuration of your project.
Then search the page for an earlier `span.glossary-term--active` with the same term.

To fix it, remove the setting, or accept that later occurrences stay plain text.
{ref}`limits-first-occurrence` lists the limits of the setting.

(trouble-not-interactive)=

## JavaScript is off or has not finished

Tooltips appear in the browser only, after the page has loaded and the terms have arrived.
Without JavaScript, the page shows plain text.
The source of the page, as the server sends it, holds no tooltips.

To check, wait until the page has loaded completely, and inspect the word again.
Check whether JavaScript is allowed for the site.

There is nothing to fix.
The text stays readable without tooltips.

(trouble-backend)=

## The backend add-on is missing or too old

The package reads the terms from `collective.glossary` 3.0.2 or a later version 3.

To check, look at the status of the request for `tooltip_terms` in the {guilabel}`Network` panel.
A status of `404` means that the backend has no such endpoint.
The page then shows plain text and no error message.
Versions before 3.0.1 answer with the terms of the whole site, whatever the navigation root.
On a multilingual site, a page then gets tooltips for the terms of every language.
{ref}`compatibility-backend-floor` says why the package needs 3.0.2.
Your Plone site lists the installed version of the add-on in {menuselection}`Site Setup --> Add-ons`.

To fix it, install or upgrade `collective.glossary` as {ref}`migrate-backend` describes.

(trouble-cache)=

## A cache answers with older terms

A browser or a caching proxy may answer the request for the terms of a reader who is not logged in.
With `plone.app.caching`, `collective.glossary` 3.1.0 lets the browser keep the answer for ten seconds and a proxy for five minutes.
A new or changed term then reaches readers who are not logged in only after that time.

To check, look at the response headers of the request for `tooltip_terms` in the {guilabel}`Network` panel.
A header `Cache-Control` with `max-age` or `s-maxage` means that caches may keep the answer.
Requests of a logged-in reader carry the query parameter `glossary-uncached` and bypass caches.

To fix it, wait for the time in the header, or purge the cache of your proxy.
{ref}`limits-caches` describes the cases.

(trouble-rewritten)=

## Another script rewrote the text

Some scripts replace the text of an element after the page has loaded, for example to truncate it.
The text that such a script writes has no tooltips.

To check, look at the element in the developer tools.
It holds no `span` with the class `glossary-text`.

There is nothing to fix in the package.
To keep the tooltips, render the text without such a script.
{ref}`limits-rewritten-text` describes the limit.
