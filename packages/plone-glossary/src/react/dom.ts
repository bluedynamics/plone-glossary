/**
 * The `body` of the page's document, read so that inserted HTML cannot
 * replace it. Browsers expose an image or an iframe on the document under
 * its `name`, before the document's own properties: a definition with an
 * image named `body` makes `document.body` that image. The getter on the
 * document's prototype cannot be shadowed. Browser only.
 */
export function documentBody(): HTMLElement | null {
  return Reflect.get(
    Document.prototype,
    'body',
    document,
  ) as HTMLElement | null;
}

/** The focused element of the page's document, read as `documentBody` reads the body. */
export function activeElement(): Element | null {
  return Reflect.get(
    Document.prototype,
    'activeElement',
    document,
  ) as Element | null;
}
