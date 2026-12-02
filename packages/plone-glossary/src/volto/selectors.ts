import { matchPath } from 'react-router';
import config from '@plone/volto/registry';
import { flattenToAppURL } from '@plone/volto/helpers/Url/Url';

interface ContentWithNavroot {
  '@id'?: unknown;
  '@components'?: { navroot?: { navroot?: { '@id'?: unknown } } };
}

interface ApiExpander {
  match?: unknown;
  GET_CONTENT?: unknown;
}

/**
 * Whether the project asks Volto to expand the navigation root when it
 * loads the content at `path`, matched as Volto matches `apiExpanders`.
 */
function expandsNavroot(path: string): boolean {
  const expanders = (config.settings.apiExpanders ?? []) as ApiExpander[];
  return expanders.some(
    (expander) =>
      !!matchPath(path, expander.match as string) &&
      ([] as unknown[]).concat(expander.GET_CONTENT ?? []).includes('navroot'),
  );
}

/**
 * The navigation root path of the content, '' for the site root, or `null`
 * while it is not known yet: the content names a navigation root
 * that is not expanded, and the project asks Volto to expand it. Volto
 * keeps the answer of a create request as the content until its own GET of
 * the new page, with the expanded navigation root, has loaded.
 */
export function getNavroot(content: unknown): string | null {
  const { '@id': path, '@components': components } =
    (content as ContentWithNavroot | null) ?? {};
  const navroot = components?.navroot;
  const id = navroot?.navroot?.['@id'];
  if (typeof id === 'string') return flattenToAppURL(id);
  if (
    navroot &&
    navroot.navroot === undefined &&
    typeof path === 'string' &&
    expandsNavroot(flattenToAppURL(path))
  ) {
    return null;
  }
  return '';
}

/**
 * Whether stored terms are out of date after a write and no request for them
 * is open, so they should be requested again.
 */
export function needsReload(
  terms: { stale?: true; loading: boolean } | undefined,
): boolean {
  return !!terms?.stale && !terms.loading;
}

/**
 * The session a token belongs to, which decides who may see the terms
 * requested with it: the user id in the token. Plone
 * renews a token with another expiry and the same user id, so a renewal
 * keeps the session. A token whose user id cannot be read counts as a
 * session of its own, the token itself.
 */
export function readSession(token: string): string {
  try {
    // The payload is the token's second part. A token without one gives an
    // empty string here, which JSON.parse rejects below.
    const payload = token
      .split('.')
      .slice(1, 2)
      .join('')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const sub: unknown = JSON.parse(atob(payload)).sub;
    return typeof sub === 'string' ? sub : token;
  } catch {
    return token;
  }
}

// The session of the last token, so a token is decoded once and not on
// every store update of every text.
let lastToken: string | undefined;
let lastSession: string | undefined;

/** The session of the store's token, `undefined` without a token. */
export function sessionOf(
  state: { userSession?: { token?: string | null } } | undefined,
): string | undefined {
  const token = state?.userSession?.token;
  if (!token) return undefined;
  if (token !== lastToken) {
    lastToken = token;
    lastSession = readSession(token);
  }
  return lastSession;
}

/**
 * Whether terms requested for `requestedFor` may be shown to `current`.
 * Terms of a reader who was not logged in may be shown to anyone,
 * terms of a logged-in user only to that user.
 */
export function mayShow(
  requestedFor: string | undefined,
  current: string | undefined,
): boolean {
  return requestedFor === undefined || requestedFor === current;
}
