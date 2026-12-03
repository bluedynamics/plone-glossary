---
myst:
  html_meta:
    "description": "The known limits of plone-glossary, grouped by their source: the design of the package, the backend and Volto, the browsers, and the size of a glossary."
    "property=og:description": "The known limits of plone-glossary, grouped by their source: the design of the package, the backend and Volto, the browsers, and the size of a glossary."
    "property=og:title": "Known limits"
    "keywords": "Plone, Volto, glossary, limits, performance, browsers"
---

# Known limits

This page lists the known limits of the package.
It groups them by their source:

- {ref}`limits-design` lists behavior that the package has on purpose, or whose fix would need a redesign or cost something else.
- {ref}`limits-first-occurrence` lists the limits that exist only when `matchOnlyFirstOccurrence` is `true`.
- {ref}`limits-backend` lists behavior that comes from the backend, from Volto, or from other add-ons.
- {ref}`limits-browsers` lists behavior that depends on the browser.
- {ref}`limits-size` lists what the size of a glossary costs.

None of the limits breaks the page, except in the cases that {ref}`limits-rewritten-text` describes.

(limits-design)=

## Limits by design

(limits-links)=

### No tooltips inside links and controls

A term inside a link, a button, or another control gets no tooltip.
{ref}`components-activation` lists the elements and roles that count as controls.
Volto's teaser block and listing block render the title and the description of each item inside a link.
Their terms get no tooltips.
A card keeps its tooltips when only its title is the link, see {doc}`/how-to-guides/tooltips-in-cards`.
{ref}`accessibility-links` explains the reason.

(limits-client-only)=

### Tooltips need JavaScript

Tooltips exist in the browser only.
The server's HTML holds the text without tooltips.
The tooltips appear once the page has become interactive and the terms of its navigation root have arrived.
Until then, and in a browser without JavaScript, readers see plain text.
The glossary view and the term view are rendered on the server and need no JavaScript.
{ref}`architecture-browser` explains the reason.

(limits-formatting)=

### Text split by formatting

The package matches each Slate text run on its own.
Formatting, such as bold text, splits a text into runs.
A word that formatting splits is not found as a whole.
For example, with `Klima` in bold followed by `wandel` in plain text, the package does not find the term `Klimawandel`.
The first part of such a word can be found as a term of its own, here `Klima`.

(limits-scripts)=

### Scripts without spaces between words

A term matches only as a whole word.
In Chinese, Japanese, Thai, and other scripts written without spaces between words, a term inside running text is not found.
A term that punctuation or a space separates from the surrounding text is found.

(limits-case-folding)=

### Case folding

Matching regardless of case uses simple case folding.
`Straße` does not match `STRASSE`.
The Turkish `İ` does not match `i`.

(limits-jamo)=

### Korean text in conjoining jamo

Text and terms match each other whether they use composed or decomposed characters.
Korean text written with separate conjoining jamo matches no term.

(limits-long-terms)=

### Terms longer than 100 characters

A term or a variant that is longer than 100 characters gets no tooltip.
The glossary view and the term view show it as usual.
{ref}`matching-rules-dropped` says how the package counts the characters.
A reader may count fewer characters than the package.
This happens in a term with emoji sequences, or with combining marks that have no composed form.

(limits-hidden-content)=

### Content hidden by styles

Terms in content that CSS or the `hidden` attribute hides get tooltips like visible ones.
Examples are a collapsed accordion panel or an inactive tab.
Content hidden with `display: none`, `visibility: hidden`, or the `hidden` attribute is out of the tab order.
Content hidden in other ways, such as a height of zero, stays in the tab order, and its triggers with it.
Content marked with `aria-hidden="true"` or `inert` gets no tooltips.
{ref}`accessibility-hidden` explains why the package follows these attributes and leaves visibility aside.

A carousel that moves its inactive slides out of view hides them in another way.
The triggers in those slides stay tab stops.
A carousel that marks the slides with `aria-hidden="true"` or `inert` gives them no triggers.
A carousel that hides them with `display: none`, `visibility: hidden`, or the `hidden` attribute takes their triggers out of the tab order.

(limits-rewritten-text)=

### Text that another script rewrites

Some scripts replace the content of an element after React has rendered it.
An example is `shave`, which truncates a long text by setting the text of the element.
Such a script also removes the package's wrapper `span.glossary-text` from that element.
The text that the script writes has no tooltips.
The page keeps working when the terms arrive later, when they go away, and when the text changes.
This holds while the text is a string or a value that React renders as nothing.
It also keeps working when the page removes the element together with the text.

If the page removes only the text and keeps the rewritten element, React cannot remove the wrapper from that element.
The same happens when the `text` changes between a string and a value that `GlossaryText` passes through, such as an element.
This holds in either direction.
React then throws an error, as it does for any node that it rendered there.
Volto shows an error message instead of the content.

A script must not change the content of the wrapper `span.glossary-text`, and must not be applied to the wrapper itself.
React owns that content.
When the terms arrive, React then throws an error, or it writes the whole text back.

(limits-page-changes)=

### Attributes of the root selector

The package follows changes of the page within one animation frame.
{ref}`components-activation` lists the changes it follows.
It does not follow a change of any other attribute, such as `class` or `id`, that the selector in `tooltipRootSelector` depends on.
Such a change takes effect at the next change of the page that the package follows.

(limits-loading)=

### Terms that cannot be loaded

When the terms cannot be loaded, the page shows plain text.
When they cannot be loaded again after a write, the page keeps the tooltips that it had.
The package requests them again when the navigation root changes, when the logged-in person changes, or after the next write in the same browser tab.
It does not retry in a loop.
{ref}`components-requests` says what counts as a write.

(limits-other-changes)=

### Changes made elsewhere

The package requests the terms again after a write in the same browser tab.
It does not notice the following changes while a page is open:

- a change in another browser, or in another tab or window of the same browser
- a change by another person
- a change made directly in the backend
- a change by an add-on or a project that writes content without Volto's content actions
- a term whose publication date or expiration date passes
- a change of your own rights, such as sharing or the groups you belong to

Such a change reaches an open page with the next request for the terms, see {ref}`components-requests`.
Loading the page again always requests them.
For a reader who is not logged in, a cache may answer that request, see {ref}`limits-caches`.

(limits-other-tabs)=

### Logins that the package does not notice

The package follows a login and a logout through Volto's cookie `auth_token`, see {ref}`components-requests`.
A login or a logout in another tab of the same browser counts from the next change of Volto's store in this tab.
A navigation always changes the store.
Until then, the page keeps the tooltips that it shows.

The package does not notice a login through Plone's cookie `__ac` alone.
Plone sets only this cookie when you log in another way than through Volto, for example through Plone's classic user interface on the same domain.
Plone's session plugin marks the cookie as `HttpOnly`, and scripts cannot read such a cookie.
The backend answers the package's requests with the terms that you may see.
The package counts these terms as terms for readers who are not logged in.
After a logout, they stay on the page until the package requests the terms again for another reason.
Such a reason is another navigation root or a write.
Caches may also keep them, see {ref}`limits-caches`.

(limits-double-click)=

### Double click on a term

The first click of a double click on a term opens its popover.
The second click closes it again.
The focus then rests on the term.
No word is selected.
You can select a term by dragging over it or with the keyboard.

(limits-tab-in-popover)=

### Tab inside an open popover

In a popover opened by a click or a key press, {kbd}`Tab` moves the focus only between the elements inside the popover.
{kbd}`Escape` closes the popover.
The next {kbd}`Tab` then goes on after the term.

(limits-wide-content)=

### Wide content in definitions

The package makes a definition fit the width of its container, see {ref}`components-classes`.
Long words and the text in table cells break.
Images and videos shrink.
Some content cannot shrink to the width of the container:

- a table with more columns than fit the container
- a table whose cell padding or borders alone are wider than the container, such as one with a large `cellpadding`
- an element whose own inline style keeps it wide, such as a `min-width`, or a table cell with `white-space: nowrap`

Such content is cut off at the edge of the container.
The part beyond the edge cannot be reached, neither by scrolling nor with the keyboard.
Readers lose it first on narrow screens and at high zoom levels.
A table that breaks the text in its cells to fit can also become hard to read.

Editors can avoid this:

- Keep tables in definitions to a few columns.
- Do not give elements in definitions fixed widths, minimum widths, or large padding.
- Put a table that needs more room on a page, and link to that page from the definition.

(limits-first-occurrence)=

## With `matchOnlyFirstOccurrence`

The following limits exist only when `matchOnlyFirstOccurrence` is `true`.
{ref}`accessibility-tab-stops` explains why the setting is off by default.

(limits-hidden-first)=

### A hidden first occurrence

The first occurrence of a term can be in content that CSS or the `hidden` attribute hides.
That occurrence then takes the only tooltip.
The visible occurrences of the term have none.

(limits-case-variants)=

### Terms that differ only in case

Terms that differ only in case count as one term, for example `EMS` and `Ems`.
Only the first of them on the page gets a tooltip.

(limits-late-content)=

### Content that loads above an open popover

Content can load later above the reading position and hold an earlier occurrence of a term whose popover is open.
That popover then closes.
If the focus was in the popover, it falls back to the `body` element of the page.
Where the next {kbd}`Tab` goes depends on the browser.

(limits-backend)=

## Limits of the backend, Volto, and other add-ons

(limits-filter)=

### What the backend's filter lets through in definitions

People who may edit terms write the definitions as rich text.
The package inserts a definition as HTML after the backend's output filter has passed it.
It does not filter the definition again.
The HTML filter settings of the Plone site decide what a definition may contain, as they do for every rich text field of the site.
A definition is as trusted as the other rich text of the site.

With the default filter settings of Plone 6.2.3 and `collective.glossary` 3.1.0, a definition keeps the following:

- the attributes `style`, `class`, `id`, `name`, `title`, `lang`, `dir`, `role`, `tabindex`, and `aria-*`, with every CSS property in `style`
- the elements `iframe`, `video`, `audio`, `details`, and `dialog`
- images and tables of any size, with their attributes `width`, `height`, and `nowrap`

The filter removes the following:

- the attributes `data-*`, `hidden`, and `popover`
- the elements `script`, `style`, `link`, `meta`, and `base`, with their content
- the elements `object`, `embed`, and `svg`
- form elements, such as `form`, `input`, and `button`, and the elements `marquee`, `font`, and `center`, whose text stays

The package keeps a definition inside its container, see {ref}`components-classes`.
Positioned elements of a definition stay inside the popover or the view.
Content that cannot shrink to the width of the container is cut off, see {ref}`limits-wide-content`.

(limits-caches)=

### Cached terms for readers who are not logged in

The backend can let browsers and caching proxies keep its answers.
`collective.glossary` 3.1.0 and later do so when `plone.app.caching` is installed and caching is enabled.
The setting keeps the terms for ten seconds in the browser and for five minutes in a caching proxy.
After a term is changed, deleted, or unpublished, a reader who is not logged in may see it as it was for that long.
From version 3.2.0 on, the change also purges a caching proxy that `plone.app.caching` purges.
The browser can still show the old terms for ten seconds.
The page shows the change only with the package's next request for the terms.

Requests of a logged-in reader carry a query parameter that keeps every cache from answering them, see {ref}`components-requests`.
The following cases defeat it:

- A caching proxy or a content delivery network that removes query strings from addresses answers such requests from its cache as well.
- The package reads the cookies `auth_token` and `__ac` to tell that a reader is logged in.
  It cannot read a cookie that the backend marks as `HttpOnly`.
  If such an `__ac` cookie logs a reader in while Volto holds no login token, their requests carry no parameter.
  From version 3.2.0 on, `collective.glossary` keeps caches from storing answers to logged-in requests.
  A caching proxy can still answer such a request with the terms for readers who are not logged in.
  Terms that only the logged-in reader may see are then missing.

(limits-shared-definitions)=

### Terms with the same title

The glossary view takes the definitions from `@tooltip_terms` of the glossary, see {ref}`components-views`.
That endpoint lists the definitions under each title and under each variant.
It does not say which term a definition belongs to.
In the list, terms with the same title therefore show the same definitions, those of all of them.
A term whose title is a variant of another term also shows the definition of that other term.
A definition that occurs twice under the same title appears once.
The popover of the same word shows these definitions as well.
The order of the shared definitions comes from the backend's catalog.
It can differ between two sites with the same terms, and after the catalog is rebuilt.
The numbers of the list carry no meaning.

(limits-title-transliteration)=

### A title that the backend cannot transliterate

The backend groups the list of the glossary view by the first character of each title, transliterated to ASCII.
It has no ASCII transliteration for some characters, such as emoji.
A term whose title consists only of such characters makes the backend's `@glossary_terms` endpoint fail for every reader who may see that term.
For such a reader, the glossary view shows the button "Try again" next to its error message.
Readers who may not see the term, for example because it is not published, get the list.
Such a term does not affect the tooltips.
Add a letter or a digit to its title.

(limits-definition-links)=

### Links in definitions

A link inside a definition always loads the whole page.
Links in rich text fields behave the same way in Volto's views.

(limits-cms-route-names)=

### Paths that contain a Volto route name

Volto treats a path as a page of its editing interface when it contains the name of an editing route followed by more characters.
Editing routes are, for example, `sharing` and `contents`.
Examples of such paths are `/de/sharing-economy` and `/de/contents-overview`.
Such pages get no tooltips.
Volto itself also renders them as pages of its editing interface, see [Volto issue 870](https://github.com/plone/volto/issues/870).

(limits-navroot-expander)=

### Volto without the `navroot` expander

The package needs the `navroot` API expander, which Volto's default configuration requests.
A project that replaces `config.settings.apiExpanders` without `navroot` makes every page count as the site root.
The package then loads the terms of the site root.
They hold the terms of all languages, and all of them get tooltips.

(limits-slate-leafs)=

### Slate leafs of other add-ons

An add-on loaded after this package can put its own Slate leaf before the package's text leaf.
That leaf then gets the text first.
Text runs with its mark get no tooltips.
Add-ons that append their leaf after the existing ones do not have this effect.

(limits-browsers)=

## Limits of browsers

(limits-lookbehind)=

### Browsers without lookbehind

The package needs lookbehind in regular expressions.
Browsers without it, such as Safari before version 16.4, show no tooltips.
The page still works.

(limits-page-down)=

### Scrolling past the end of a popover in Firefox

In Firefox, a key that scrolls, such as {kbd}`Page Down`, scrolls the page once a popover shows the end of its definition.
A scroll of the page closes the popover.
The focus returns to the term.
Chrome keeps the page where it is.

(limits-activation-after-focus)=

### Activating a term in the moment it gets the focus

When the focus moves to a term outside the visible part of the page, the browser scrolls the page.
The browser reports that scroll a few milliseconds later.
A scroll of the page closes an open popover.
A popover that opens before that report closes again at once.
A person who presses a key after the focus has moved does not meet this.
Assistive technology that moves the focus and activates the term in one step may meet it.

(limits-same-letter)=

### The letter already in the address bar

Following the link of the letter whose section is already in the address bar moves the focus to its heading after the browser's own jump.
This relies on the order in which the browser handles the jump.
It was checked in Chromium and Firefox.
Other browsers are not tested.

(limits-size)=

## Size of the glossary

The package is built and tested for glossaries of up to about 1000 terms.
A larger glossary is outside that design.
It still gets tooltips, unless its terms together are too large for the browser's JavaScript engine, see {ref}`matching-rules-never-throws`.
Its size costs time twice, in the download of the terms and in matching.

(limits-download)=

### Download of the terms

The browser downloads all terms of the page's navigation root in one request, each with all its definitions.
`@tooltip_terms` lists the definitions under each title and again under each variant.
A term with three variants therefore sends its definitions four times.
For 500 terms, the backend of the package's acceptance tests took about 1.5 seconds to load and filter every term for one answer.
A caching proxy in front of the backend saves that time for readers who are not logged in, see {ref}`compatibility-caching`.
The browser downloads them again in these cases:

- The reader moves to another navigation root and back.
- The reader logs in or out.
- Content is written in the same browser tab.

{ref}`components-requests` lists when the package requests the terms.

(limits-matching-time)=

### Time to match

A glossary of ordinary terms of up to about 1000 terms stays fast, see the measurements below.

A crafted set of terms can make matching slow within that size.
Such a set has hundreds of terms of several words that all begin with the same words.
The cost grows with the number of such terms and with the length of their common beginning.
The limit of 100 characters per term bounds that length, see {ref}`limits-long-terms`.
In the measurements behind this page, 1000 such terms took up to 10 seconds to prepare in Node.js.
Marking a page whose texts each begin with the common beginning took another 45 seconds.
Marking a page whose texts repeat the common beginning took 190 seconds.
When the common beginning was a phrase that occurs in ordinary text, every page took about a second longer.
Only a person who may add terms to a glossary can create such a set.

In a larger glossary, matching takes longer.
The cost comes from terms of several words that begin alike.
Examples are terms that begin with the same word, or with the same letters as many words of the text.
With several thousand such terms, marking a page can take a second or more.
Single-word terms stay fast, also when they begin alike.

The following measurements create the matcher and mark 300 texts of 300 characters each.
The texts contain words such as `terminal` and `terms`.
The measurements ran in Node.js on an idle machine.
Each value is the median of several runs.

| Terms | Time |
| --- | --- |
| 1000 terms of one word | 3 milliseconds |
| 5000 terms of one word | 10 milliseconds |
| 5000 terms of one word, every second match in another case than the term | 95 milliseconds |
| 5000 terms of two words whose beginning matches many words of the text, such as `term1 uebergang` | 1.1 seconds |
| 5000 terms of two words that share their first word, such as `station term1` | 0.34 seconds |

Text with soft hyphens or decomposed characters takes 2.2 to 2.6 times as long as other text.
