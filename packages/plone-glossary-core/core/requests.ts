/*
 * Requests of a logged-in reader bypass caches. The backend may let caches
 * keep its answers for everyone (collective.glossary 3.1.0 with
 * plone.app.caching: public, ten seconds in the browser, five minutes in a
 * proxy), without telling the answers of logged-in readers apart. From 3.2.0
 * on, it keeps those answers private, but a proxy may still answer a login
 * without an Authorization header with the answer for everyone. An editor
 * must see their own change, and terms of a logged-in session must not come
 * back from a cache after the logout. Such a request therefore carries a
 * query parameter whose value changes with every request; a request without
 * a login carries none and is cached as the backend decides. Each adapter
 * decides when its reader is logged in.
 */
export const BYPASS_PARAMETER = 'glossary-uncached';

let bypassCount = 0;

/**
 * The path of one request of a logged-in reader: `path` with the bypass
 * parameter. The value is a time and a counter, unique for each call and
 * free of anything about the reader.
 */
export function uncachedPath(path: string): string {
  bypassCount += 1;
  return `${path}?${BYPASS_PARAMETER}=${Date.now().toString(36)}.${bypassCount}`;
}
