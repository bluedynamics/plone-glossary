---
myst:
  html_meta:
    "description": "How to show glossary tooltips of plone-glossary in the text of your own Volto block with the component GlossaryText."
    "property=og:description": "How to show glossary tooltips of plone-glossary in the text of your own Volto block with the component GlossaryText."
    "property=og:title": "Show tooltips in your own block"
    "keywords": "Plone, Volto, glossary, GlossaryText, block"
---

# Show tooltips in your own block

This guide shows you how to show tooltips in the text of your own block.
Slate text gets tooltips without further work.
Follow this guide for a text that your block renders from a plain string, such as a field of the block's data.

(block-import)=

## Import `GlossaryText`

Import the component from the package entry in the view of your block:

```ts
import { GlossaryText } from '@bluedynamics/plone-glossary';
```

Do not import it from a path inside the package.
{ref}`components-public-api` lists what a project may import.

(block-render)=

## Render the text through `GlossaryText`

Pass the string as the prop `text` and render the component as an element.
The following view of a quote block renders its quote with tooltips:

```tsx
import type { JSX } from 'react';
import type { BlockViewProps } from '@plone/types';
import { GlossaryText } from '@bluedynamics/plone-glossary';

interface QuoteViewProps {
  data: BlockViewProps['data'];
}

export default function QuoteView({ data }: QuoteViewProps): JSX.Element {
  const quote = typeof data.quote === 'string' ? data.quote : '';
  const source = typeof data.source === 'string' ? data.source : '';
  return (
    <figure className="quote-block">
      <blockquote>
        <p>
          <GlossaryText text={quote} />
        </p>
      </blockquote>
      {source && <figcaption>{source}</figcaption>}
    </figure>
  );
}
```

The view takes the type of its `data` from Volto's `BlockViewProps` in `@plone/types`.
A project that Cookieplone generates has `@plone/types` as a development dependency of its add-on.
Apart from `@type` and `variation`, Volto types the fields of the block's `data` as `unknown`.
The view therefore checks that a field is a string before it uses it.

Keep these rules in mind:

- Render `<GlossaryText text={text} />`.
  Do not call `GlossaryText` as a function.
- Pass a string.
  A value of another type is rendered unchanged and gets no tooltips.
- Keep the text outside links and buttons.
  A term inside an interactive element gets no tooltip.
  If your block links to another page, follow {doc}`tooltips-in-cards`.
- Expect tooltips only where the package activates them.
  The text must be inside the element that `tooltipRootSelector` selects, `main` by default.
  The page must be on a route of `tooltipRoutes`.
  See {ref}`settings-tooltiprootselector` and {ref}`settings-tooltiproutes`.

{ref}`components-glossarytext` describes the component and its behavior.

(block-register)=

## Register the block

Register the view in the configuration of your add-on:

```ts
import type { ConfigType } from '@plone/registry';
import QuoteView from './QuoteView';

export default function applyConfig(config: ConfigType) {
  // Without an edit component, Volto's editor shows the view of a block and
  // the fields of its blockSchema in the sidebar.
  config.blocks.blocksConfig.quote = {
    id: 'quote',
    title: 'Quote',
    icon: config.blocks.blocksConfig.title.icon,
    group: 'text',
    view: QuoteView,
    blockSchema: {
      title: 'Quote',
      fieldsets: [
        { id: 'default', title: 'Default', fields: ['quote', 'source'] },
      ],
      properties: {
        quote: { title: 'Quote', widget: 'textarea' },
        source: { title: 'Source' },
      },
      required: [],
    },
    restricted: false,
    mostUsed: false,
    sidebarTab: 1,
  };
  return config;
}
```

The registration compiles with TypeScript's `strict` option and needs no cast.
The example has no edit component.
Editors enter the quote and its source in the sidebar.
The example reuses the icon of the title block.
Import an icon of your own instead.
[Blocks settings](https://6.docs.plone.org/volto/blocks/settings.html) in the Volto documentation describes each setting of a block.

The demo add-on in the repository of the package registers this block in the same way.

(block-check)=

## Check the block

1. Add your block to a page and enter a text that contains a glossary term.
2. Save the page.
   The term has a dotted underline.
3. Press {kbd}`Tab` until the term has the focus.
4. Press {kbd}`Enter`.
   The popover with the definition opens.
   The focus moves into the popover.
5. Press {kbd}`Escape`.
   The popover closes.
   The focus returns to the term.
