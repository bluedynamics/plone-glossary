---
myst:
  html_meta:
    "description": "plone-glossary shows the terms of a Plone glossary as tooltips in your pages and provides views for the glossary and its terms."
    "property=og:description": "plone-glossary shows the terms of a Plone glossary as tooltips in your pages and provides views for the glossary and its terms."
    "property=og:title": "plone-glossary"
---

# plone-glossary

`@bluedynamics/plone-glossary` shows the terms of your Plone glossary as tooltips in the text of your pages.
It also provides the views for a glossary and for a single term.
Readers open a tooltip with the mouse, by touch, or with the keyboard.

The package is an add-on for Volto 19, from version 19.5.1 on.
It reads the terms from the backend add-on `collective.glossary`, version 3.0.2 or a later version 3.
{doc}`reference/compatibility` lists the supported and the tested versions, also of Plone.
Until version 1.0.0, every version is a prerelease, marked by a suffix such as `-alpha.1`.
The [changelog](https://github.com/bluedynamics/plone-glossary/blob/main/CHANGELOG.md) lists every release and what changed in it.

(index-start)=

## Where to start

- To see the package work on a new site, follow the tutorial {doc}`tutorials/first-glossary-tooltip`.
- To add the package to your project, follow {doc}`how-to-guides/install`.
- To move a project from `@rohberg/volto-slate-glossary`, follow {doc}`how-to-guides/migrate-from-volto-slate-glossary`.
- To write a glossary as an editor, follow {doc}`how-to-guides/write-a-glossary`.

(index-cost)=

## What the tooltips cost

- Tooltips need JavaScript.
  They appear once the page has become interactive and the terms have arrived.
  The server's HTML holds the text without them, see {ref}`limits-client-only`.
- The browser downloads all terms of the page's navigation root with their definitions in one request, see {ref}`limits-download`.
- The package is built and tested for glossaries of up to about 1000 terms.
  A crafted set of terms can make matching slow within that size, see {ref}`limits-size`.
- A term inside a link or another control gets no tooltip, see {ref}`limits-links`.

(index-sections)=

## Sections of this documentation

````{grid} 1 1 2 2
:gutter: 3

```{grid-item-card} Tutorials
:link: tutorials/index
:link-type: doc

Learn the package by doing, one guided lesson at a time.
```

```{grid-item-card} How-to guides
:link: how-to-guides/index
:link-type: doc

Follow the steps to one goal in your own Volto project.
```

```{grid-item-card} Reference
:link: reference/index
:link-type: doc

Look up facts about the package while you work.
```

```{grid-item-card} Concepts
:link: concepts/index
:link-type: doc

Read why the package works the way it does.
```
````

```{toctree}
:maxdepth: 2
:hidden: true

tutorials/index
how-to-guides/index
reference/index
concepts/index
```
