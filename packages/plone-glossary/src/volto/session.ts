import type { StoreState } from './selectors';

/**
 * The session a token belongs to, which decides who may see the terms
 * requested with it: the user id in the token. Plone
 * renews a token with another expiry and the same user id, so a renewal
 * keeps the session. A token whose user id cannot be read counts as a
 * session of its own, the token itself.
 */
function readSession(token: string): string {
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
export function sessionOf(state: StoreState | undefined): string | undefined {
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
