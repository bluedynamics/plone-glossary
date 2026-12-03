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

/** Volto's login cookie, whose token Volto's API client sends with every request. */
const LOGIN_TOKEN = /(?:^|;)\s*auth_token=([^;]+)/;

/**
 * The token of the cookie `auth_token`, if the browser has one that scripts
 * may read. Without a document, as on the server, or when the browser
 * blocks reading the cookies, the access throws and there is none.
 */
function cookieToken(): string | undefined {
  try {
    return LOGIN_TOKEN.exec(document.cookie)?.[1];
  } catch {
    return undefined;
  }
}

// The cookie's token for the latest state of the store. Every text asks for
// the session at every store update, and one read of the cookies takes
// about ten microseconds in Chrome: they are read once per state.
const UNREAD = {};
let cookieState: unknown = UNREAD;
let cookieOfState: string | undefined;

/**
 * The session of the requests made now, `undefined` without a login. In the
 * browser, Volto's API client sends the token of the cookie `auth_token`,
 * and a login or a logout in another tab changes that cookie and not this
 * tab's store: the cookie decides while it exists, the store's token
 * otherwise. On the server, the store holds the token of the page request's
 * cookie. Read once per state of the store, so a change of the cookie counts
 * from the next store update, for example a navigation.
 */
export function sessionOf(state: StoreState | undefined): string | undefined {
  if (state !== cookieState) {
    cookieState = state;
    cookieOfState = cookieToken();
  }
  const token = cookieOfState ?? state?.userSession?.token;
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
