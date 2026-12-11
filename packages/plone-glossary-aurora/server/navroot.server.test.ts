// @vitest-environment node
import { navrootOf } from './navroot.server';

// The terms route asks the backend for `<content path>/@tooltip_terms` and
// for nothing else: a splat that could name another endpoint, another
// folder than it spells, or a query gives no content path.
describe('navrootOf', () => {
  it.each([
    [undefined, '/'],
    ['', '/'],
    ['en', '/en'],
    ['en/sub', '/en/sub'],
    ['en/my-page_2.html', '/en/my-page_2.html'],
    ['en/a b', '/en/a b'],
    ['en/a~b,c$(1)', '/en/a~b,c$(1)'],
    ['en/a@b', '/en/a@b'],
  ])('%j is the content path %j', (splat, path) => {
    expect(navrootOf(splat)).toBe(path);
  });

  it.each([
    ['..'],
    ['.'],
    ['en/../x'],
    ['en/./x'],
    ['en/..'],
    ['en//x'],
    ['en/'],
    ['/en'],
    ['@users'],
    ['@@search'],
    ['en/@search'],
    ['en/@@edit'],
    ['++api++/en'],
    ['en/++api++'],
    ['en/a+b'],
    ['en/%2e%2e'],
    ['en%2Fx'],
    ['en/a%20b'],
    ['en/a?b'],
    ['en/a#b'],
    ['en\\x'],
    ['en/a\u0000b'],
    ['en/a\nb'],
    ['en/a\tb'],
    ['en/a\u007fb'],
    ['en/a:b'],
    ['en/a;b'],
    ['en/a&b=c'],
    ['en/ä'],
    ['http://other/x'],
  ])('%j is no content path', (splat) => {
    expect(navrootOf(splat)).toBeNull();
  });
});
