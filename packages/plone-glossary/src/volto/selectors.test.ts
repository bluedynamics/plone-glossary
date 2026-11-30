import { getNavroot, mayShow, sessionOf } from './selectors';
import { jwt } from './test-utils';

describe('getNavroot', () => {
  it('reads the navroot from the content', () => {
    const content = {
      '@components': {
        navroot: { navroot: { '@id': 'http://localhost:8080/Plone/de' } },
      },
    };
    expect(getNavroot(content)).toBe('/de');
  });

  it.each([[undefined], [{}], [{ '@components': {} }]])(
    'falls back to the site root for %j',
    (c) => {
      expect(getNavroot(c)).toBe('');
    },
  );
});

// R103: the terms belong to the session they were requested in.
describe('sessionOf', () => {
  const state = (token: string | null) => ({ userSession: { token } });

  it('is undefined without a token', () => {
    expect(sessionOf(state(null))).toBeUndefined();
    expect(sessionOf({})).toBeUndefined();
    expect(sessionOf(undefined)).toBeUndefined();
  });

  it('is the user id of the token', () => {
    expect(sessionOf(state(jwt({ sub: 'admin', exp: 1 })))).toBe('admin');
    expect(sessionOf(state(jwt({ sub: 'editor', exp: 1 })))).toBe('editor');
  });

  it('stays the same for a renewed token of the same user', () => {
    // Plone's @login-renew issues a new token with another expiry and the
    // same user id.
    const first = jwt({ sub: 'admin', exp: 1796072915, fullname: null });
    const renewed = jwt({ sub: 'admin', exp: 1796072917, fullname: '' });
    expect(renewed).not.toBe(first);
    expect(sessionOf(state(renewed))).toBe(sessionOf(state(first)));
  });

  it.each([['not-a-token'], ['a.!!!.c'], [jwt({ exp: 1 })], [jwt({ sub: 7 })]])(
    'counts a token without a readable user id as a session of its own: %s',
    (token) => {
      expect(sessionOf(state(token))).toBe(token);
    },
  );
});

describe('mayShow', () => {
  it('shows terms to the session they were requested for', () => {
    expect(mayShow('admin', 'admin')).toBe(true);
    expect(mayShow(undefined, undefined)).toBe(true);
  });

  it('shows terms of a reader who was not logged in to everyone', () => {
    expect(mayShow(undefined, 'admin')).toBe(true);
  });

  it('never shows terms of a logged-in user to another session', () => {
    expect(mayShow('admin', undefined)).toBe(false);
    expect(mayShow('admin', 'editor')).toBe(false);
  });
});
