// @vitest-environment node
import { createHash } from 'node:crypto';
import { jwt } from '../test-utils';
import { sessionOf } from './session.server';

// The session decides who may see the terms requested with a token. It goes
// into the page's HTML, so it never holds the token, whose cookie is
// httpOnly.
describe('sessionOf', () => {
  it('is null without a token', async () => {
    expect(await sessionOf(undefined)).toBeNull();
    expect(await sessionOf('')).toBeNull();
  });

  it('is the user id of the token', async () => {
    expect(await sessionOf(jwt({ sub: 'admin', exp: 1 }))).toBe('admin');
    expect(await sessionOf(jwt({ sub: 'editor', exp: 1 }))).toBe('editor');
  });

  it.each([['not-a-token'], ['a.!!!.c'], [jwt({ exp: 1 })], [jwt({ sub: 7 })]])(
    'is the SHA-256 digest of a token without a readable user id, never the token: %s',
    async (token) => {
      const session = await sessionOf(token);
      expect(session).toMatch(/^[0-9a-f]{64}$/);
      expect(session).toBe(createHash('sha256').update(token).digest('hex'));
      expect(session).not.toContain(token);
      expect(await sessionOf(token)).toBe(session);
    },
  );

  it('gives two tokens without a user id two sessions', async () => {
    expect(await sessionOf('first')).not.toBe(await sessionOf('second'));
  });
});
