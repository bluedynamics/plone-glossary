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

/**
 * The user id in a login token, the `sub` of its payload, which decides the
 * session of the terms requested with the token. Plone renews a token with
 * another expiry and the same user id, so a renewal keeps the session.
 * `undefined` when the token has no user id that can be read. The token is
 * read, not verified: the backend verifies it with every request.
 */
export function tokenSubject(token: string): string | undefined {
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
    return typeof sub === 'string' ? sub : undefined;
  } catch {
    return undefined;
  }
}
