---
myst:
  html_meta:
    "description": "How to exclude an area of a page from the glossary tooltips of plone-glossary, change the area that gets them, and show them in the title and the description."
    "property=og:description": "How to exclude an area of a page from the glossary tooltips of plone-glossary, change the area that gets them, and show them in the title and the description."
    "property=og:title": "Choose where tooltips appear"
    "keywords": "Plone, Volto, glossary, data-glossary, tooltipRootSelector, titleBlock, descriptionBlock"
---

# Choose where tooltips appear

This guide shows you how to choose the parts of a page whose terms get tooltips.
It covers these tasks:

- exclude an area of a page
- change the area of the page that gets tooltips
- show tooltips in the title and the description of a page
- show tooltips on some routes only

(area-exclude)=

## Exclude an area

Put the attribute `data-glossary="off"` on the element that holds the area.
Terms inside that element stay plain text, also in nested elements and in Slate text.
In your own views, a small component can set the attribute:

```tsx
import type { JSX, ReactNode } from 'react';

interface NoTooltipsProps {
  children: ReactNode;
}

/** An area whose text gets no glossary tooltips. */
export default function NoTooltips({ children }: NoTooltipsProps): JSX.Element {
  return <div data-glossary="off">{children}</div>;
}
```

Render the area as the children of `NoTooltips`.
Only the value `off` has this effect.
You can set or remove the attribute after the page has loaded.
The package follows the change.
{ref}`settings-data-glossary` describes the attribute.

Editors cannot set the attribute in Volto's editor.
Set it in the code of a view or a theme.

(area-root)=

## Change the area of the page

By default, only text inside the `main` element of the page gets tooltips.
Set `tooltipRootSelector` to a CSS selector for the area that should get them:

```ts
import type { ConfigType } from '@plone/registry';
import type { GlossarySettings } from '@bluedynamics/plone-glossary';

export default function applyConfig(config: ConfigType) {
  const glossary: Partial<GlossarySettings> = {
    tooltipRootSelector: 'main, #footer',
  };
  config.settings.glossary = Object.assign(
    {},
    config.settings.glossary,
    glossary,
  );
  return config;
}
```

The example adds the footer, which has the `id` `footer` in Volto's default theme.
Text in the footer gets tooltips only if your theme renders it as Slate text or through `GlossaryText`.

Test the selector in the console of your browser's developer tools with `document.querySelectorAll`.
It lists the elements that the selector matches.
It throws an error for an invalid selector.
The package raises no error for an invalid selector.
With such a selector, no term on the page gets a tooltip.
{ref}`settings-tooltiprootselector` describes the setting.

(area-title-description)=

## Show tooltips in the title and the description

Volto's own views of the title block and the description block render their text without tooltips.
The package has views of its own for both blocks.
Switch them on with Volto's named configurations, in the list of add-ons of your project:

```js
const addons = [
  '@bluedynamics/plone-glossary:titleBlock,descriptionBlock',
];
```

In the key `addons` of a {file}`package.json`, write the same string.
{ref}`settings-block-views` describes both views and how to switch them on in code instead.

The package's views render the same elements and classes as Volto's views, `h1.documentFirstHeading` and `p.documentDescription`.
They put the text into the wrapper `span.glossary-text`, also when the text is empty.
An element with an empty title or description is therefore not `:empty`.
If your theme hides an empty description with `.documentDescription:empty`, use `.documentDescription:has(> .glossary-text:empty)` instead.

(area-routes)=

## Show tooltips on some routes only

To switch the tooltips off on whole routes, set `tooltipRoutes`.
{doc}`limit-tooltips-to-routes` shows how.

(area-check)=

## Check the areas

1. Restart Volto after you change its configuration.
2. Open a page with a glossary term in the area that you excluded.
   The term has no dotted underline.
   {kbd}`Tab` moves past it without stopping.
3. Open a page with a glossary term inside the area of your selector.
   The term has a dotted underline.
4. Open a page whose title or description contains a glossary term.
   The term in the title or the description has a dotted underline.
