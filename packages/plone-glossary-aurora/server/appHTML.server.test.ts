// @vitest-environment node
import { toAppHTML } from './appHTML.server';

// A definition reaches the browser without an address of the backend: its
// links and images point into the app.
describe('toAppHTML', () => {
  const API_PATH = 'http://b/plone';

  it('turns a link to the backend into a link of the app', () => {
    expect(toAppHTML('<a href="http://b/plone/en/x">x</a>', API_PATH)).toBe(
      '<a href="/en/x">x</a>',
    );
  });

  it('turns an address through ++api++ into a path of the app', () => {
    expect(
      toAppHTML('<a href="http://b/plone/++api++/en/x">x</a>', API_PATH),
    ).toBe('<a href="/en/x">x</a>');
    expect(toAppHTML('<a href="http://b/plone/++api++">x</a>', API_PATH)).toBe(
      '<a href="/">x</a>',
    );
  });

  it('turns the source of an image into a path of the app', () => {
    expect(
      toAppHTML(
        '<img src="http://b/plone/en/i.png/@@images/image/preview" alt="">',
        API_PATH,
      ),
    ).toBe('<img src="/en/i.png/@@images/image/preview" alt="">');
  });

  it('turns the site itself into the root of the app', () => {
    expect(toAppHTML('<a href="http://b/plone">x</a>', API_PATH)).toBe(
      '<a href="/">x</a>',
    );
    expect(toAppHTML("<a href='http://b/plone/'>x</a>", API_PATH)).toBe(
      "<a href='/'>x</a>",
    );
    expect(toAppHTML('http://b/plone', API_PATH)).toBe('/');
    expect(toAppHTML('see http://b/plone now', API_PATH)).toBe('see / now');
  });

  it('keeps a query and a fragment', () => {
    expect(toAppHTML('<a href="http://b/plone?x=1">x</a>', API_PATH)).toBe(
      '<a href="/?x=1">x</a>',
    );
    expect(toAppHTML('<a href="http://b/plone#top">x</a>', API_PATH)).toBe(
      '<a href="/#top">x</a>',
    );
  });

  it('turns every address of the backend', () => {
    expect(
      toAppHTML(
        '<a href="http://b/plone/a">a</a> <a href="http://b/plone/b">b</a>',
        API_PATH,
      ),
    ).toBe('<a href="/a">a</a> <a href="/b">b</a>');
  });

  it('takes an address of the backend with a trailing slash', () => {
    expect(
      toAppHTML('<a href="http://b/plone/en">x</a>', 'http://b/plone/'),
    ).toBe('<a href="/en">x</a>');
  });

  it('leaves other addresses as they are', () => {
    const others = [
      '<a href="http://b/plonex/y">x</a>',
      '<a href="http://b/plone-site/y">x</a>',
      '<a href="http://other/plone/en/x">x</a>',
      '<a href="https://b/plone/en/x">x</a>',
      '<a href="/en/x">x</a>',
      'plain text',
    ];
    others.forEach((html) => expect(toAppHTML(html, API_PATH)).toBe(html));
  });

  it('reads the address of the backend literally, not as a pattern', () => {
    expect(
      toAppHTML('<a href="http://bx/plone/en">x</a>', 'http://b./plone'),
    ).toBe('<a href="http://bx/plone/en">x</a>');
  });

  it('never throws, and changes nothing without an address of the backend', () => {
    const html = '<a href="http://b/plone/en/x">x</a>';
    expect(toAppHTML(html, '')).toBe(html);
    expect(toAppHTML(html, undefined as unknown as string)).toBe(html);
  });
});
