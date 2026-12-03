---
myst:
  html_meta:
    "description": "How editors set up a glossary on a Plone site with plone-glossary and write terms, variants, and definitions that give readers useful tooltips."
    "property=og:description": "How editors set up a glossary on a Plone site with plone-glossary and write terms, variants, and definitions that give readers useful tooltips."
    "property=og:title": "Write a glossary that helps readers"
    "keywords": "Plone, Volto, glossary, editors, terms, variants, definitions, multilingual"
---

# Write a glossary that helps readers

This guide is for editors of a Plone site.
It shows you how to set up a glossary and write terms that give your readers useful tooltips.
You need an account that may add and publish content.

(editors-place)=

## Put the glossary in the right folder

A page shows the terms of the glossaries in its part of the site.
On a multilingual site, each language folder, such as `/en` or `/de`, is such a part.
A subsite can be a part of its own.
A page in a subsite shows only the terms of the glossaries inside the subsite.
A page in the part of the site around the subsite shows the terms of the subsite's glossaries as well.
On a site without language folders and subsites, every page shows the terms of every glossary.
Ask the administrator of your site which folders are subsites.

1. Go to the language folder or the subsite of the pages that should get the tooltips.
2. In the toolbar, select {guilabel}`Add`, then {guilabel}`Glossary`.
3. Enter a {guilabel}`Title`, such as `Glossary`.
4. Select {guilabel}`Save`.

Repeat these steps in each language folder and in each subsite that needs tooltips.
A page in `/de` gets no tooltips from a glossary in `/en`.
You may put more than one glossary in a language folder.
The pages in that folder then get the terms of all of them.

(editors-term)=

## Add a term

1. Open the glossary.
2. In the toolbar, select {guilabel}`Add`, then {guilabel}`Term`.
3. Enter the word in {guilabel}`Glossary Term`, as your pages spell it.
4. Write the explanation in {guilabel}`Definition`.
   A term without a definition gets no tooltip.
5. Add other forms of the word under {guilabel}`Variants`, see {ref}`editors-variants`.
6. Select {guilabel}`Save`.

By default, the term matches its word whether a page writes it in capitals or not.
A term written in capitals only, such as `CO2`, matches only in capitals.

(editors-variants)=

## Add variants for other forms of a word

A term matches only a whole word, never a part of a longer word.
A plural or another form of the word matches only as a variant.
For example, the term `Climate` needs the variant `Climates` for the plural.

Type each form into the field {guilabel}`Variants` and press {kbd}`Enter`.
Each form becomes an entry of its own.
A variant shows the definition of its term.

Add an abbreviation as a variant as well, such as `GHG` for `Greenhouse gas`.

(editors-good-terms)=

## Choose words that help readers

By default, every word on a page that matches a term becomes a control.
People who use the keyboard stop at each of them when they press {kbd}`Tab`.
A term that matches many words makes a page tiring to read with the keyboard.

- Do not use a common word as a term or a variant.
- Do not use a name as a term or a variant, such as the name of your organization.
  The name may occur on many pages.
- Do not use a single letter or a unit, such as `m` or `a`, as a term or a variant.
  It matches every time it stands alone as a word.
- Give each term its own title.
  Terms with the same title share their definitions in the tooltip and in the glossary.
  So does a term whose title is a variant of another term.
- Keep terms shorter than 100 characters.
  A longer term gets no tooltip.

Some words get no tooltip, whatever the glossary holds.
Words inside a link get none.
The titles and descriptions in teasers and in lists of pages get none either.

(editors-definitions)=

## Write the definitions

Start the definition with a sentence that explains the term.
The tooltip is narrow.
With the default styles of the package and of Volto, it is at most about 340 pixels wide.

- Keep tables in a definition to a few columns.
  A table wider than the tooltip is cut off at its edge.
  Readers cannot reach the part beyond the edge.
  Put a large table on a page of its own, and link to that page from the definition.
- Images in a definition shrink to the width of the tooltip.
- A link in a definition loads the whole linked page.

(editors-publish)=

## Publish the glossary and its terms

A new glossary and a new term are private.
Readers who are not logged in see only published terms.
You see the private terms in the tooltips as well, while you are logged in.

1. Open the glossary.
2. In the toolbar, select {guilabel}`More`.
3. Open the menu below {guilabel}`State` and choose {guilabel}`Publish`.
4. Repeat these steps for each term.

To see what your readers see, open the page in a private window of your browser.

(editors-timing)=

## Know when a change appears

Your change appears in your own browser tab right after you save it.
Other readers see it after they reload the page, or when they next come to the site.
A page that is already open in another tab or browser keeps the old terms until it is reloaded.

Your site may also keep copies of the terms for readers who are not logged in.
With the caching of `collective.glossary`, such a reader may see the old state for up to five minutes.
Ask the administrator of your site whether it caches the terms.

(editors-check)=

## Check a term

1. Open a page whose text contains the term.
   The term in the text has a dotted underline.
2. Press {kbd}`Tab` until the term has the focus, then press {kbd}`Enter`.
   The definition opens.
3. Press {kbd}`Escape`.
   The definition closes.
4. Open the same page in a private window of your browser.
   If the page and the term are published, the term has a dotted underline there as well.
