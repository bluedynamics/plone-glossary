import { tokenSubject } from '@bluedynamics/plone-glossary-core/core';

/**
 * The session of a login token, which decides who may see the terms
 * requested with it: `null` without a token, the user id in the token, or,
 * when the token has none that can be read, the SHA-256 digest of the token
 * in hexadecimal. Never the token itself: the session goes into the page's
 * HTML as a marker, and the login cookie that holds the token is httpOnly,
 * so that no script of the page reads it.
 */
export async function sessionOf(
  token: string | undefined,
): Promise<string | null> {
  if (!token) return null;
  const subject = tokenSubject(token);
  if (subject !== undefined) return subject;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
