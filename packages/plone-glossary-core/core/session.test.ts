import { mayShow, tokenSubject } from './session';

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

// The user id in a login token decides the session of the terms requested
// with it, in both adapters.
describe('tokenSubject', () => {
  /** A token with the payload `payload`, encoded as base64url, unsigned. */
  const jwt = (payload: object) => {
    const encode = (part: object) =>
      btoa(JSON.stringify(part))
        .replace(/=+$/, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
    return `${encode({ typ: 'JWT', alg: 'HS256' })}.${encode(payload)}.signature`;
  };

  it('is the sub of the payload', () => {
    expect(tokenSubject(jwt({ sub: 'admin', exp: 1 }))).toBe('admin');
    expect(tokenSubject(jwt({ sub: 'editor', exp: 1 }))).toBe('editor');
  });

  it('reads a payload with the characters of base64url', () => {
    const token = jwt({ sub: '?>?>' });
    const payload = token.split('.')[1];
    expect(payload).toContain('-');
    expect(payload).toContain('_');
    expect(tokenSubject(token)).toBe('?>?>');
  });

  it('reads the second part of a token with three dots', () => {
    expect(tokenSubject(`${jwt({ sub: 'admin' })}.more`)).toBe('admin');
  });

  it.each([
    ['the empty string', ''],
    ['a token without a payload', 'not-a-token'],
    ['an empty payload', 'header..signature'],
    ['a payload that is no base64', 'a.!!!.c'],
    ['a payload that is no JSON', `a.${btoa('not json')}.c`],
    ['a payload that is null', `a.${btoa('null')}.c`],
    ['a payload without a sub', jwt({ exp: 1 })],
    ['a sub that is a number', jwt({ sub: 7 })],
  ])('is undefined for %s', (_, token) => {
    expect(tokenSubject(token)).toBeUndefined();
  });
});
