---
myst:
  html_meta:
    "description": "How to add to the trigger of plone-glossary with a wrapper, or replace it with a component of your own that stays accessible."
    "property=og:description": "How to add to the trigger of plone-glossary with a wrapper, or replace it with a component of your own that stays accessible."
    "property=og:title": "Replace or wrap the trigger"
    "keywords": "Plone, Volto, glossary, GlossaryTrigger, trigger, registry, accessibility"
---

# Replace or wrap the trigger

This guide shows you how to change the trigger, the control that opens the popover of a term.
You can wrap the package's trigger to add something to it, or replace it with a component of your own.

Wrap the trigger when you want to add to it, such as a marker after the term.
A wrapper keeps the tested behavior of the package's trigger.
Replace the trigger only when it must behave differently.
A replacement must then provide that behavior itself.

(trigger-wrap)=

## Wrap the package's trigger

Write a component that renders the exported `GlossaryTrigger` and passes all props on.
The following component `MarkedTrigger` adds a decorative marker after the trigger:

```tsx
import type { JSX } from 'react';
import {
  GlossaryTrigger,
  type GlossaryTriggerProps,
} from '@bluedynamics/plone-glossary';

/**
 * The package's trigger with a decorative marker after it. The marker is
 * hidden from assistive technology, and the trigger keeps its behavior.
 */
export default function MarkedTrigger(
  props: GlossaryTriggerProps,
): JSX.Element {
  return (
    <>
      <GlossaryTrigger {...props} />
      <span className="my-glossary-marker" aria-hidden="true" />
    </>
  );
}
```

Keep these rules in mind:

- Pass all props on to `GlossaryTrigger`.
- Mark what you add as `aria-hidden="true"` when it only decorates.
- Add no element that takes the focus or responds to a press.
  The trigger stays the only control of the term.
- Give the marker its look with a rule of your own on its class, such as `my-glossary-marker`.

The exported `GlossaryTrigger` is the package's own component.
Your wrapper can therefore take its place in the registry without rendering itself.
{ref}`components-trigger` lists the props.

(trigger-register)=

## Register your component

Register your component under the name `GlossaryTrigger` in the configuration of your add-on:

```ts
import type { ComponentType } from 'react';
import type { ConfigType } from '@plone/registry';
import MarkedTrigger from './MarkedTrigger';

export default function applyConfig(config: ConfigType) {
  // Volto's registry types its components without props.
  config.registerComponent({
    name: 'GlossaryTrigger',
    component: MarkedTrigger as ComponentType,
  });
  return config;
}
```

Your add-on must come after `@bluedynamics/plone-glossary` in the list of add-ons of your project.
Alternatively, it names the package in its own `addons` list, as {ref}`install-register` shows.
Your registration then replaces the package's.

The cast `as ComponentType` is needed with TypeScript's `strict` option.
In JavaScript, leave it out.

The demo add-on in the repository of the package has both files.
It exports the registration as its named configuration `markedTrigger`.

(trigger-replace)=

## Replace the trigger

Write a component that takes the props in {ref}`components-trigger`.
Register it as in the previous section.
The package renders your component in place of the text of each active occurrence.
Your component gets none of the behavior of the package's trigger.

Your component must keep the trigger accessible:

- Render the visible text from the prop `text`.
  Show each line break in it as a `br` element.
- Give the control the role `button`.
- Make it reachable with {kbd}`Tab`.
- Make its accessible name the visible text.
  Voice control users then say what they see.
- Open the definitions with the mouse, by touch, and with {kbd}`Enter` and {kbd}`Space`.
- Move the focus into the opened definitions.
  Name that dialog after the prop `term`.
- Close the definitions with {kbd}`Escape`.
  Return the focus to the control.
- Set `aria-expanded` on the control while the definitions are open.
- If the definitions open on hover as well, let {kbd}`Escape` close them wherever the focus is.
  Keep them open while the pointer rests on the control or on the definitions.
- You may insert the values of `definitions` as HTML.
  They have passed the backend's output filter.
  Insert no HTML from any other source.

{ref}`components-default-trigger` describes how the package's own trigger meets these points.
The package's tests do not check a replacement.
Check yours with axe, and by hand as {doc}`test-accessibility-by-hand` describes.

(trigger-check)=

## Check the trigger

1. Restart Volto.
2. Open a page whose text contains a glossary term.
   The term has a dotted underline.
   With the wrapper and a rule for its class, the marker follows the term.
3. Press {kbd}`Tab` until the term has the focus.
4. Press {kbd}`Enter`.
   The popover with the definition opens.
   The focus moves into the popover.
5. Press {kbd}`Escape`.
   The popover closes.
   The focus returns to the term.
6. Check the page with axe, for example with its browser extension, while the popover is closed and while it is open.
   Axe reports no violation of the WCAG A and AA rules.
