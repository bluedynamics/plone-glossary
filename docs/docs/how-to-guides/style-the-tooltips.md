---
myst:
  html_meta:
    "description": "How to change the underline, the width, and the colors of the glossary tooltips of plone-glossary, add a dark theme, and keep the contrast that WCAG asks for."
    "property=og:description": "How to change the underline, the width, and the colors of the glossary tooltips of plone-glossary, add a dark theme, and keep the contrast that WCAG asks for."
    "property=og:title": "Style the tooltips"
    "keywords": "Plone, Volto, glossary, CSS, custom properties, dark theme, contrast, forced colors"
---

# Style the tooltips

This guide shows you how to change the look of the tooltips with your own CSS.
It covers the underline of a term, the width and the colors of the popover, a dark theme, and forced colors mode.

Put your rules into a stylesheet of your add-on.
Import it in a module of the add-on, for example with `import './glossary-theme.css';` in its {file}`src/index.ts`.
Style only the classes and custom properties that {ref}`components-classes` and {ref}`components-custom-properties` list.
The other markup of the popover comes from react-aria-components and can change.

(styling-properties)=

## Change the underline and the width

Set the package's custom properties on `:root`:

```css
:root {
  --glossary-term-underline-color: #0b5394;
  --glossary-term-underline-style: solid;
  --glossary-popover-max-width: 30rem;
}
```

The underline shows that the term is a control.
Give it a contrast of at least 3:1 against the page background, as WCAG success criterion 1.4.11 asks for parts of controls.
The blue in the example has a contrast of 7.83:1 against white.
By default, the underline has the color of the text.

(styling-dark)=

## Add a dark theme

The package's stylesheet gives the popover fixed colors for a light page.
{ref}`components-classes` lists them with their contrast.
A dark theme must replace them.
It must keep a contrast of at least 4.5:1 for text, as WCAG success criterion 1.4.3 asks.
It must keep at least 3:1 for the border of the popover, as success criterion 1.4.11 asks.
Links in a definition take the link color of your theme.
Check them against the background of the popover as well.

Add the following rules if your theme has a dark color scheme that follows the system's setting:

```css
@media (prefers-color-scheme: dark) {
  :root {
    --glossary-term-underline-color: currentcolor;
  }

  :root .glossary-popover {
    border-color: #8f8f8f;
    background: #1e1e1e;
    box-shadow: 0 2px 8px rgb(0 0 0 / 60%);
    color: #ececec;
  }

  :root .glossary-popover a {
    color: #9ecbff;
  }

  :root .glossary-alphabet .unmatched {
    color: #a6a6a6;
  }
}
```

Volto's default theme has no dark color scheme.
With it, these rules make the popover dark on a light page whenever the system uses the dark color scheme.

To try the dark theme, switch your operating system or your browser to the dark color scheme.
In Chrome or Edge, you can instead emulate `prefers-color-scheme: dark` in the panel {guilabel}`Rendering` of the developer tools.

Each selector starts with `:root`.
The rule then wins over the package's rule for the same class, whatever the order of the stylesheets.
If your theme switches to dark with a class on the `html` element, leave out the media query.
Write `html` with that class in place of `:root`, for example `html.dark .glossary-popover`.

The example has these contrasts on a page background of `#121212`:

- The text of the popover, `#ececec` on `#1e1e1e`, has 14.11:1.
- The links in the popover, `#9ecbff` on `#1e1e1e`, have 9.87:1.
- The border of the popover, `#8f8f8f`, has 5.15:1 against the popover and 5.79:1 against the page.
- The letters without terms in the glossary view, `#a6a6a6` on `#121212`, have 7.69:1.

The blue underline of the previous section would have only 2.39:1 against `#121212`.
The dark theme therefore sets the underline back to the color of the text.

(styling-forced-colors)=

## Keep the tooltips visible in forced colors mode

In forced colors mode, such as a contrast theme of Windows, the browser replaces your colors with the colors of the system.
It also removes shadows.
The border is then what sets the popover apart from the page.

- Keep a border on `.glossary-popover`.
  To hide it in the normal color schemes, give it the color `transparent` instead of removing it.
  In forced colors mode, the browser draws such a border in a system color.
- Keep the underline of the trigger as a text decoration.
  Do not draw it with a shadow.
- Do not set `forced-color-adjust: none` on the trigger or the popover.

(styling-text)=

## Style the text that holds the terms

`GlossaryText` renders each text inside a `span` with the class `glossary-text`, see {ref}`components-text`.
To style that text, select it through this element, for example `.my-teaser .glossary-text`.
A rule that expects the text as a direct child of its element no longer reaches it.

(styling-check)=

## Check the styles

1. Open a page whose text contains a glossary term.
   The term shows your underline.
2. Press {kbd}`Tab` until the term has the focus.
   The focus outline is visible.
3. Press {kbd}`Enter`.
   The popover shows your colors.
4. Check the contrast of the popover with axe or with the contrast checker of your browser's developer tools.
   Check the open popover in the light and in the dark color scheme of your operating system or browser.
5. Turn on a contrast theme in the Windows settings.
   In Chrome or Edge, you can instead emulate `forced-colors: active` in the panel {guilabel}`Rendering` of the developer tools.
   The underline, the focus outline, and the border of the popover stay visible.
