import config from '@plone/volto/registry';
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

// R105: content whose navigation root is not expanded yet, such as the
// answer of a create request that Volto keeps as the content until the
// new page has loaded.
describe('getNavroot for content whose navigation root is not expanded', () => {
  const unexpandedAt = (path: string) => ({
    '@id': `http://localhost:8080/Plone${path}`,
    '@components': {
      navroot: { '@id': `http://localhost:8080/Plone${path}/@navroot` },
    },
  });
  const original = config.settings.apiExpanders;
  afterEach(() => {
    config.settings.apiExpanders = original;
  });

  it('waits when the project asks Volto to expand the navigation root', () => {
    config.settings.apiExpanders = [
      { match: '', GET_CONTENT: ['breadcrumbs', 'navroot'] },
    ];
    expect(getNavroot(unexpandedAt('/en/new'))).toBeNull();
  });

  it('uses the site root when the project does not ask for it', () => {
    // An entry for an action that is not GET_CONTENT, which the types of
    // Volto do not name.
    config.settings.apiExpanders = [
      { match: '', GET_CONTENT: ['breadcrumbs'] },
      { match: '/en', GET_SOMETHING_ELSE: ['navroot'] },
    ] as typeof config.settings.apiExpanders;
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    config.settings.apiExpanders = [];
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    // Volto's API middleware reads a missing setting as no expanders.
    config.settings.apiExpanders = undefined as never;
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
  });

  it('matches the expanders by path, as Volto does', () => {
    config.settings.apiExpanders = [{ match: '/de', GET_CONTENT: ['navroot'] }];
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    expect(getNavroot(unexpandedAt('/de/neu'))).toBeNull();
  });

  it('uses the site root when the content has no navigation root component', () => {
    config.settings.apiExpanders = [{ match: '', GET_CONTENT: ['navroot'] }];
    expect(getNavroot({ '@components': {} })).toBe('');
    expect(getNavroot({})).toBe('');
    const { '@id': id, ...withoutId } = unexpandedAt('/en/new');
    expect(id).toBeTruthy();
    expect(getNavroot(withoutId)).toBe('');
    // Expanded, but without an address: nothing to wait for.
    expect(
      getNavroot({ '@id': id, '@components': { navroot: { navroot: {} } } }),
    ).toBe('');
  });
});

describe('sessionOf remembers the last token', () => {
  const state = (token: string | null) => ({ userSession: { token } });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decodes a token once', () => {
    const token = jwt({ sub: 'once', exp: 42 });
    const decode = vi.spyOn(globalThis, 'atob');
    expect(sessionOf(state(token))).toBe('once');
    expect(sessionOf(state(token))).toBe('once');
    expect(sessionOf(state(token))).toBe('once');
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('gives every token of a sequence its own session, as without the memory', () => {
    const admin = jwt({ sub: 'admin', exp: 1 });
    const withoutUser = jwt({ exp: 1 });
    const sequence: [string | null, string | undefined][] = [
      [admin, 'admin'],
      [admin, 'admin'],
      [jwt({ sub: 'editor', exp: 1 }), 'editor'],
      ['not-a-token', 'not-a-token'],
      ['not-a-token', 'not-a-token'],
      ['a.!!!.c', 'a.!!!.c'],
      [withoutUser, withoutUser],
      [admin, 'admin'],
      [jwt({ sub: 'admin', exp: 2 }), 'admin'],
      [null, undefined],
      [admin, 'admin'],
    ];
    for (const [token, session] of sequence) {
      expect(sessionOf(state(token))).toBe(session);
    }
  });
});
