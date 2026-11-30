import { flattenToAppURL } from '@plone/volto/helpers/Url/Url';

/** The navigation root path of the content, or '' for the site root. */
export function getNavroot(content: unknown): string {
  const id = (
    content as {
      '@components'?: { navroot?: { navroot?: { '@id'?: string } } };
    } | null
  )?.['@components']?.navroot?.navroot?.['@id'];
  return typeof id === 'string' ? flattenToAppURL(id) : '';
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
 * The session of the store's token (R103): the user id in the token, or
 * `undefined` without a token. Plone renews a token with another expiry and the
 * same user id, so a renewal keeps the session. A token whose user id
 * cannot be read counts as a session of its own, the token itself.
 */
export function sessionOf(
  state: { userSession?: { token?: string | null } } | undefined,
): string | undefined {
  const token = state?.userSession?.token;
  if (!token) return undefined;
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const sub: unknown = JSON.parse(atob(payload)).sub;
    return typeof sub === 'string' ? sub : token;
  } catch {
    return token;
  }
}

/**
 * Whether terms requested for `requestedFor` may be shown to `current`
 * (R103). Terms of a reader who was not logged in may be shown to anyone,
 * terms of a logged-in user only to that user.
 */
export function mayShow(
  requestedFor: string | undefined,
  current: string | undefined,
): boolean {
  return requestedFor === undefined || requestedFor === current;
}
