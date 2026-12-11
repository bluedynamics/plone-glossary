import { glossaryGroupsOf, itemsOf, sectionsOf, tooltipItemsOf } from './terms';

describe('itemsOf', () => {
  it.each([[null], [undefined], ['nope'], [42]])(
    'finds no items in %j',
    (result) => {
      expect(itemsOf(result)).toBeUndefined();
    },
  );

  it('reads the items of an object', () => {
    expect(itemsOf({ items: [1] })).toEqual([1]);
  });
});

describe('tooltipItemsOf', () => {
  it('returns the items of the answer', () => {
    const items = [{ term: 'Klima', definition: ['<p>k</p>'] }];
    expect(tooltipItemsOf({ items })).toEqual(items);
  });

  it.each([[null], ['nope'], [{}], [{ items: 'nope' }], [{ items: {} }]])(
    'returns no items for the answer %j',
    (result) => {
      expect(tooltipItemsOf(result)).toEqual([]);
    },
  );
});

describe('glossaryGroupsOf joins the filtered definitions', () => {
  const entry = (title: string, extra: object = {}) => ({
    '@id': `/en/glossary/${title.toLowerCase()}`,
    id: title.toLowerCase(),
    title,
    terms: [],
    definition: `<p>raw ${title}</p>`,
    description: '',
    ...extra,
  });
  const load = (groups: Record<string, unknown>, definitions: unknown) =>
    glossaryGroupsOf({ items: groups }, definitions) as Record<string, unknown>;
  const definitionsOf = (items: Record<string, unknown>, letter: string) =>
    (items[letter] as { definitions: unknown }[]).map(
      (stored) => stored.definitions,
    );

  it('keeps no definition of @glossary_terms and takes the filtered one by title', () => {
    const marker = '<img src="x" onerror="window.rawMarker = true">';
    const items = load(
      { K: [entry('Klima', { definition: `<p>Klima</p>${marker}` })] },
      { items: [{ term: 'Klima', definition: ['<p>Klima</p><img>'] }] },
    );
    expect(items['K']).toEqual([
      {
        '@id': '/en/glossary/klima',
        id: 'klima',
        title: 'Klima',
        terms: [],
        description: '',
        definitions: ['<p>Klima</p><img>'],
      },
    ]);
    expect(JSON.stringify(items)).not.toContain('onerror');
  });

  it('gives terms with the same title the same definitions', () => {
    const items = load(
      {
        B: [
          entry('Breeze', { '@id': '/en/glossary/breeze' }),
          entry('Breeze', { '@id': '/en/glossary/breeze-2' }),
        ],
      },
      {
        items: [{ term: 'Breeze', definition: ['<p>one</p>', '<p>two</p>'] }],
      },
    );
    expect(definitionsOf(items, 'B')).toEqual([
      ['<p>one</p>', '<p>two</p>'],
      ['<p>one</p>', '<p>two</p>'],
    ]);
  });

  it('joins by the exact title: a variant or another case is another key', () => {
    const items = load(
      {
        B: [entry('Breeze'), entry('breeze')],
        G: [entry('Gust', { terms: ['Breeze', 'Squall'] })],
      },
      {
        items: [
          { term: 'Breeze', definition: ['<p>breeze</p>', '<p>gust</p>'] },
          { term: 'breeze', definition: ['<p>lower</p>'] },
          { term: 'Gust', definition: ['<p>gust</p>'] },
          { term: 'Squall', definition: ['<p>gust</p>'] },
        ],
      },
    );
    expect(definitionsOf(items, 'B')).toEqual([
      ['<p>breeze</p>', '<p>gust</p>'],
      ['<p>lower</p>'],
    ]);
    expect(definitionsOf(items, 'G')).toEqual([['<p>gust</p>']]);
  });

  it('lists a term without a filtered definition without one', () => {
    const items = load(
      {
        C: [entry('Calm'), entry('constructor')],
        S: [entry('Still')],
        _: [entry('__proto__')],
      },
      { items: [{ term: 'Calm', definition: [''] }] },
    );
    expect(definitionsOf(items, 'C')).toEqual([[], []]);
    expect(definitionsOf(items, 'S')).toEqual([[]]);
    expect(definitionsOf(items, '_')).toEqual([[]]);
  });

  it('drops repeats of an identical definition', () => {
    const items = load(
      { K: [entry('Klima', { terms: ['Klima'] })] },
      {
        items: [
          { term: 'Klima', definition: ['<p>k</p>', '<p>k</p>', '<p>j</p>'] },
        ],
      },
    );
    expect(definitionsOf(items, 'K')).toEqual([['<p>k</p>', '<p>j</p>']]);
  });

  it.each([
    [null],
    ['nope'],
    [{}],
    [{ items: 'nope' }],
    [
      {
        items: [
          null,
          'Klima',
          { term: 42, definition: ['<p>n</p>'] },
          { term: 'Klima', definition: '<p>n</p>' },
          { term: 'Klima', definition: [42, null, { html: '<p>n</p>' }] },
        ],
      },
    ],
  ])('lists the terms without definitions for the answer %j', (definitions) => {
    const items = load({ K: [entry('Klima')] }, definitions);
    expect(definitionsOf(items, 'K')).toEqual([[]]);
  });

  it('keeps the usable definitions next to malformed ones', () => {
    const items = load(
      { K: [entry('Klima')] },
      {
        items: [
          { term: 'Klima', definition: [42, '<p>k</p>'] },
          { term: 'Klima', definition: ['<p>j</p>'] },
        ],
      },
    );
    expect(definitionsOf(items, 'K')).toEqual([['<p>k</p>', '<p>j</p>']]);
  });

  it('removes the definition from entries it cannot join and leaves the rest to the view', () => {
    const items = load(
      {
        A: 'broken',
        K: [null, 'Klima', entry('x', { title: { de: 'Klima' } })],
      },
      { items: [{ term: 'Klima', definition: ['<p>k</p>'] }] },
    );
    expect(items).toEqual({
      A: 'broken',
      K: [
        null,
        'Klima',
        {
          '@id': '/en/glossary/x',
          id: 'x',
          title: { de: 'Klima' },
          terms: [],
          description: '',
          definitions: [],
        },
      ],
    });
  });

  it.each([
    [null],
    ['nope'],
    [{}],
    [{ items: null }],
    [{ items: [] }],
    [{ items: 'nope' }],
  ])('gives no groups for the answer %j', (terms) => {
    expect(glossaryGroupsOf(terms, { items: [] })).toEqual({});
  });
});

describe('sectionsOf', () => {
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

  it('lists the entries that can be shown', () => {
    const { letters, sections } = sectionsOf({
      A: [null, { title: 1 }, { title: 'Apple' }],
    });
    expect(letters).toEqual(ALPHABET);
    expect(sections).toEqual([
      {
        letter: 'A',
        entries: [{ id: null, title: 'Apple', variants: [], definitions: [] }],
      },
    ]);
  });

  it('gives no section for a group that is no list', () => {
    expect(sectionsOf({ B: 'x' })).toEqual({ letters: ALPHABET, sections: [] });
    expect(sectionsOf({})).toEqual({ letters: ALPHABET, sections: [] });
  });

  it('keeps only strings of the variants and the definitions', () => {
    const { sections } = sectionsOf({
      K: [
        {
          '@id': '/en/glossary/klima',
          title: 'Klima',
          terms: ['Klima', 1, null, 'Wetter'],
          definitions: ['<p>k</p>', 2, {}],
        },
        { title: 'Kälte', terms: 'nope', definitions: 'nope' },
      ],
    });
    expect(sections[0]?.entries).toEqual([
      {
        id: '/en/glossary/klima',
        title: 'Klima',
        variants: ['Klima', 'Wetter'],
        definitions: ['<p>k</p>'],
      },
      { id: null, title: 'Kälte', variants: [], definitions: [] },
    ]);
  });

  it('puts the groups outside A to Z after Z, in the groups order', () => {
    const { letters, sections } = sectionsOf({
      Ä: [{ title: 'Ärger' }],
      Z: [{ title: 'Zeit' }],
    });
    expect(letters).toEqual([...ALPHABET, 'Ä']);
    expect(letters.slice(-2)).toEqual(['Z', 'Ä']);
    expect(sections.map((s) => s.letter)).toEqual(['Z', 'Ä']);
  });

  it('adds no letter for a group outside A to Z without a usable entry', () => {
    expect(sectionsOf({ Ä: 'x' }).letters).toEqual(ALPHABET);
    expect(sectionsOf({ Ä: [null] }).letters).toEqual(ALPHABET);
  });

  it('takes the id of an entry only when it is a string', () => {
    const { sections } = sectionsOf({
      A: [
        { '@id': 3, title: 'One' },
        { '@id': '/a', title: 'Two' },
      ],
    });
    expect(sections[0]?.entries.map((e) => e.id)).toEqual([null, '/a']);
  });
});
