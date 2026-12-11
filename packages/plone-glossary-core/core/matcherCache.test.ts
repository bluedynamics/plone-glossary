import { createMatcherCache } from './matcherCache';
import type { GlossaryTerm } from './types';

const make = (): GlossaryTerm[] => [
  { term: 'Klima', definition: ['<p>d</p>'] },
];
const toApp = (html: string) => html.replaceAll('http://backend', '');

describe('createMatcherCache', () => {
  it('returns the same matcher for the same items array', () => {
    const getMatcher = createMatcherCache(toApp);
    const items = make();
    expect(getMatcher(items, false)).toBe(getMatcher(items, false));
    expect(getMatcher(items, true)).toBe(getMatcher(items, true));
  });

  it('returns different matchers for different case options', () => {
    const getMatcher = createMatcherCache(toApp);
    const items = make();
    expect(getMatcher(items, true)).not.toBe(getMatcher(items, false));
  });

  it('returns a new matcher for a new items array', () => {
    const getMatcher = createMatcherCache(toApp);
    expect(getMatcher(make(), false)).not.toBe(getMatcher(make(), false));
  });

  it('keeps a cache per call', () => {
    const items = make();
    expect(createMatcherCache(toApp)(items, false)).not.toBe(
      createMatcherCache(toApp)(items, false),
    );
  });
});

describe('createMatcherCache: definitions', () => {
  it('converts string definitions and leaves malformed entries to the matcher', () => {
    const getMatcher = createMatcherCache(toApp);
    const items = [
      null,
      { term: 'Wetter', definition: null },
      {
        term: 'Klima',
        definition: ['<a href="http://backend/de/x">x</a>', 42],
      },
    ] as never;
    const [segment] = getMatcher(items, false).match('Klima');
    expect(segment).toMatchObject({
      type: 'term',
      definitions: ['<a href="/de/x">x</a>'],
    });
    expect(getMatcher(items, false).match('Wetter')).toEqual([
      { type: 'text', text: 'Wetter' },
    ]);
  });

  it('keeps a definition whose conversion throws', () => {
    const getMatcher = createMatcherCache((html) => {
      if (html.includes('bad')) throw new Error('no');
      return html.toUpperCase();
    });
    const items = [{ term: 'Klima', definition: ['<p>bad</p>', '<p>ok</p>'] }];
    const [segment] = getMatcher(items, false).match('Klima');
    expect(segment).toMatchObject({
      definitions: ['<p>bad</p>', '<P>OK</P>'],
    });
  });
});
