import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';

const escapeRegExp = (value: string): string =>
  value.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/**
 * `html` with every address of the backend turned into the app's
 * root-relative path, as Volto's `flattenHTMLToAppURL` does: `apiPath`, with
 * or without `/++api++`, followed by `/`, `?`, `#`, a quote, whitespace,
 * `<`, `>`, or the end of the text. A link or an image in a definition then
 * points into the app, and the browser never sees the backend's address.
 * Another address, such as `apiPath` followed by more characters of a name,
 * stays as it is. Never throws: without an address of the backend, `html`
 * stays as it is.
 */
export function toAppHTML(html: string, apiPath: string): string {
  try {
    const base = apiPath.replace(/\/+$/, '');
    if (!base) return html;
    const address = new RegExp(
      `${escapeRegExp(base)}(?:/\\+\\+api\\+\\+)?(?:/|(?=[?#"'\\s<>]|$))`,
      'g',
    );
    return html.replace(address, '/');
  } catch {
    return html;
  }
}

/**
 * The items with every definition's addresses of the backend turned into
 * the app's. Items and definitions of another shape are passed on as they
 * are, for the matcher, which leaves them out.
 */
export function withAppURLs(
  items: GlossaryTerm[],
  apiPath: string,
): GlossaryTerm[] {
  return items.map((item) =>
    item && Array.isArray(item.definition)
      ? {
          ...item,
          definition: item.definition.map((definition) =>
            typeof definition === 'string'
              ? toAppHTML(definition, apiPath)
              : definition,
          ),
        }
      : item,
  );
}
