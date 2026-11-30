import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';
import { getGlossaryTerms, getTooltipTerms } from './actions';
import { glossaryTerms, glossaryTooltipTerms } from './reducers';
import { contentWrites } from './test-utils';

const pending = (navroot: string) => ({
  type: `${GET_GLOSSARY_TOOLTIP_TERMS}_PENDING`,
  navroot,
});
const success = (navroot: string, result: unknown) => ({
  type: `${GET_GLOSSARY_TOOLTIP_TERMS}_SUCCESS`,
  navroot,
  result,
});
const fail = (navroot: string) => ({
  type: `${GET_GLOSSARY_TOOLTIP_TERMS}_FAIL`,
  navroot,
  error: new Error('x'),
});
const items = [{ term: 'Klima', definition: ['<p>d</p>'] }];

describe('glossaryTooltipTerms', () => {
  it('starts empty', () => {
    expect(glossaryTooltipTerms(undefined, { type: '@@INIT' })).toEqual({
      navroot: null,
      items: [],
      loading: false,
      loaded: false,
      error: null,
    });
  });

  it('remembers the navroot while loading and drops items of another navroot (F4)', () => {
    const s1 = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      success('/de', { items }),
    );
    const s2 = glossaryTooltipTerms(s1, pending('/en'));
    expect(s2).toMatchObject({
      navroot: '/en',
      items: [],
      loading: true,
      loaded: false,
    });
  });

  it('stores items on success', () => {
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      success('/de', { items }),
    );
    expect(s).toEqual({
      navroot: '/de',
      items,
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('ignores a late answer for an earlier navroot', () => {
    // Real requests: an answer carries the mark of its request (A2).
    const de = requestOf(getTooltipTerms('/de'));
    const en = requestOf(getTooltipTerms('/en'));
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, de.pending),
      en.pending,
    );
    expect(glossaryTooltipTerms(s, de.success({ items }))).toEqual(s);
    expect(glossaryTooltipTerms(s, de.fail())).toEqual(s);
  });

  it.each([
    [{}],
    [{ error: { type: 'NotFound' } }],
    [null],
    [{ items: 'nope' }],
  ])('treats the answer %j as an empty list', (result) => {
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      success('/de', result),
    );
    expect(s).toEqual({
      navroot: '/de',
      items: [],
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('ends empty and loaded on failure', () => {
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      fail('/de'),
    );
    expect(s).toMatchObject({
      navroot: '/de',
      items: [],
      loaded: true,
      loading: false,
    });
    expect(s.error).toBeInstanceOf(Error);
  });

  it('marks a failure without error object as failed', () => {
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      { type: `${GET_GLOSSARY_TOOLTIP_TERMS}_FAIL`, navroot: '/de' },
    );
    expect(s.error).toBeTruthy();
  });

  it('keeps the state on unrelated actions', () => {
    const s = glossaryTooltipTerms(undefined, { type: 'OTHER' });
    expect(glossaryTooltipTerms(s, { type: 'OTHER' })).toBe(s);
  });

  it('tolerates a pending action without navroot', () => {
    expect(
      glossaryTooltipTerms(undefined, {
        type: `${GET_GLOSSARY_TOOLTIP_TERMS}_PENDING`,
      }).navroot,
    ).toBeNull();
  });

  it('starts afresh for a pending action without navroot after the terms of a navroot', () => {
    const s = glossaryTooltipTerms(
      glossaryTooltipTerms(undefined, pending('/de')),
      success('/de', { items }),
    );
    expect(
      glossaryTooltipTerms(s, {
        type: `${GET_GLOSSARY_TOOLTIP_TERMS}_PENDING`,
      }),
    ).toEqual({
      navroot: null,
      items: [],
      loading: true,
      loaded: false,
      error: null,
    });
  });

  it('finishes when neither the pending nor the answer names a navroot (C20)', () => {
    const s = glossaryTooltipTerms(undefined, {
      type: `${GET_GLOSSARY_TOOLTIP_TERMS}_PENDING`,
    });
    expect(
      glossaryTooltipTerms(s, {
        type: `${GET_GLOSSARY_TOOLTIP_TERMS}_SUCCESS`,
        result: { items },
      }),
    ).toMatchObject({ navroot: null, items, loading: false, loaded: true });
    expect(
      glossaryTooltipTerms(s, { type: `${GET_GLOSSARY_TOOLTIP_TERMS}_FAIL` }),
    ).toMatchObject({ loading: false, loaded: true });
  });
});

const gPending = (path: string) => ({
  type: `${GET_GLOSSARY_TERMS}_PENDING`,
  path,
});
const gSuccess = (path: string, result: unknown) => ({
  type: `${GET_GLOSSARY_TERMS}_SUCCESS`,
  path,
  result,
});
const gFail = (path: string) => ({
  type: `${GET_GLOSSARY_TERMS}_FAIL`,
  path,
  error: new Error('x'),
});
const byLetter = {
  K: [
    {
      '@id': '/de/glossar/klima',
      id: 'klima',
      title: 'Klima',
      terms: ['Klima'],
      definition: '<p>d</p>',
      description: '',
    },
  ],
};

describe('glossaryTerms', () => {
  it('starts empty', () => {
    expect(glossaryTerms(undefined, { type: '@@INIT' })).toEqual({
      path: null,
      items: {},
      loading: false,
      loaded: false,
      error: null,
    });
  });

  it('remembers the path while loading and drops items of another path', () => {
    const s1 = glossaryTerms(
      glossaryTerms(undefined, gPending('/de/glossar')),
      gSuccess('/de/glossar', { items: byLetter }),
    );
    const s2 = glossaryTerms(s1, gPending('/en/glossary'));
    expect(s2).toMatchObject({
      path: '/en/glossary',
      items: {},
      loading: true,
      loaded: false,
    });
  });

  it('stores items on success', () => {
    const s = glossaryTerms(
      glossaryTerms(undefined, gPending('/de/glossar')),
      gSuccess('/de/glossar', { items: byLetter }),
    );
    expect(s).toEqual({
      path: '/de/glossar',
      items: byLetter,
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('ignores a late answer for an earlier path', () => {
    // Real requests: an answer carries the mark of its request (A2).
    const de = requestOf(getGlossaryTerms('/de/glossar'));
    const en = requestOf(getGlossaryTerms('/en/glossary'));
    const s = glossaryTerms(glossaryTerms(undefined, de.pending), en.pending);
    expect(glossaryTerms(s, de.success({ items: byLetter }))).toEqual(s);
    expect(glossaryTerms(s, de.fail())).toEqual(s);
  });

  it.each([
    [{}],
    [{ error: { type: 'NotFound' } }],
    [null],
    [{ items: 'nope' }],
    [{ items: [] }],
  ])('treats the answer %j as an empty list', (result) => {
    const s = glossaryTerms(
      glossaryTerms(undefined, gPending('/de/glossar')),
      gSuccess('/de/glossar', result),
    );
    expect(s).toEqual({
      path: '/de/glossar',
      items: {},
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('ends empty and loaded on failure', () => {
    const s = glossaryTerms(
      glossaryTerms(undefined, gPending('/de/glossar')),
      gFail('/de/glossar'),
    );
    expect(s).toMatchObject({
      path: '/de/glossar',
      items: {},
      loaded: true,
      loading: false,
    });
    expect(s.error).toBeInstanceOf(Error);
  });

  it('marks a failure without error object as failed', () => {
    const s = glossaryTerms(glossaryTerms(undefined, gPending('/p')), {
      type: `${GET_GLOSSARY_TERMS}_FAIL`,
      path: '/p',
    });
    expect(s.error).toBeTruthy();
  });

  it('keeps the state on unrelated actions', () => {
    const s = glossaryTerms(undefined, { type: 'OTHER' });
    expect(glossaryTerms(s, { type: 'OTHER' })).toBe(s);
  });

  it('tolerates a pending action without path', () => {
    expect(
      glossaryTerms(undefined, { type: `${GET_GLOSSARY_TERMS}_PENDING` }).path,
    ).toBeNull();
  });

  it('finishes when neither the pending nor the answer names a path (C20)', () => {
    const s = glossaryTerms(undefined, {
      type: `${GET_GLOSSARY_TERMS}_PENDING`,
    });
    expect(
      glossaryTerms(s, {
        type: `${GET_GLOSSARY_TERMS}_SUCCESS`,
        result: { items: byLetter },
      }),
    ).toMatchObject({ path: null, items: byLetter, loaded: true });
    expect(
      glossaryTerms(s, { type: `${GET_GLOSSARY_TERMS}_FAIL` }),
    ).toMatchObject({ loading: false, loaded: true });
  });
});

// R101: after a successful write in this browser the stored terms are out of
// date until the next request for them starts.
const writeTypes = contentWrites.map(([, write]) => write().type);

describe('glossaryTooltipTerms after a write (R101)', () => {
  const loaded = glossaryTooltipTerms(
    glossaryTooltipTerms(undefined, pending('/de')),
    success('/de', { items }),
  );

  it.each(writeTypes)(
    'marks the terms stale after %s succeeded, not after it failed',
    (type) => {
      expect(glossaryTooltipTerms(loaded, { type: `${type}_FAIL` })).toBe(
        loaded,
      );
      expect(glossaryTooltipTerms(loaded, { type: `${type}_SUCCESS` })).toEqual(
        { ...loaded, stale: true },
      );
    },
  );

  it('keeps the items while the same navroot loads again and when that fails', () => {
    const stale = glossaryTooltipTerms(loaded, {
      type: 'CREATE_CONTENT_SUCCESS',
    });
    const reloading = glossaryTooltipTerms(stale, pending('/de'));
    expect(reloading).toEqual({
      navroot: '/de',
      items,
      loading: true,
      loaded: true,
      error: null,
    });
    const failed = glossaryTooltipTerms(reloading, fail('/de'));
    expect(failed).toMatchObject({ items, loading: false, loaded: true });
    expect(failed.error).toBeInstanceOf(Error);
  });

  it('keeps the flag until the next request starts', () => {
    const stale = glossaryTooltipTerms(
      glossaryTooltipTerms(glossaryTooltipTerms(undefined, pending('/de')), {
        type: 'UPDATE_CONTENT_SUCCESS',
      }),
      success('/de', { items }),
    );
    expect(stale).toMatchObject({ items, loaded: true, stale: true });
    expect(glossaryTooltipTerms(stale, pending('/de')).stale).toBeUndefined();
    expect(glossaryTooltipTerms(stale, pending('/en')).stale).toBeUndefined();
  });
});

describe('glossaryTerms after a write (R101)', () => {
  const loaded = glossaryTerms(
    glossaryTerms(undefined, gPending('/de/glossar')),
    gSuccess('/de/glossar', { items: byLetter }),
  );

  it.each(writeTypes)(
    'marks the terms stale after %s succeeded, not after it failed',
    (type) => {
      expect(glossaryTerms(loaded, { type: `${type}_FAIL` })).toBe(loaded);
      expect(glossaryTerms(loaded, { type: `${type}_SUCCESS` })).toEqual({
        ...loaded,
        stale: true,
      });
    },
  );

  it('keeps the flag until the next request starts, which loads as usual', () => {
    const stale = glossaryTerms(
      glossaryTerms(glossaryTerms(undefined, gPending('/de/glossar')), {
        type: 'DELETE_CONTENT_SUCCESS',
      }),
      gSuccess('/de/glossar', { items: byLetter }),
    );
    expect(stale).toMatchObject({ items: byLetter, stale: true });
    expect(glossaryTerms(stale, gPending('/de/glossar'))).toEqual({
      path: '/de/glossar',
      items: {},
      loading: true,
      loaded: false,
      error: null,
    });
  });
});

/**
 * The pending action and the answers of a request, as Volto's middleware
 * builds them: everything but `request` and `type` is passed on.
 */
function requestOf(action: { type: string; request: unknown }) {
  const { request, type, ...rest } = action;
  return {
    pending: { ...rest, type: `${type}_PENDING` },
    success: (result: unknown) => ({
      ...rest,
      type: `${type}_SUCCESS`,
      result,
    }),
    fail: () => ({ ...rest, type: `${type}_FAIL`, error: new Error('x') }),
  };
}

// A2: the key comes back while an earlier request for it is still open.
describe('answers of earlier requests', () => {
  const newer = [{ term: 'Wetter', definition: ['<p>w</p>'] }];

  it('glossaryTooltipTerms accepts only the answer of its latest request', () => {
    const r2 = requestOf(getTooltipTerms('/en'));
    const r3 = requestOf(getTooltipTerms('/de'));
    const r4 = requestOf(getTooltipTerms('/en'));
    let s = glossaryTooltipTerms(undefined, r2.pending);
    s = glossaryTooltipTerms(s, r3.pending);
    s = glossaryTooltipTerms(s, r4.pending);
    // A late failure of the earlier request leaves the latest one open.
    expect(glossaryTooltipTerms(s, r2.fail())).toBe(s);
    s = glossaryTooltipTerms(s, r4.success({ items: newer }));
    expect(s).toMatchObject({ navroot: '/en', items: newer, loaded: true });
    expect(glossaryTooltipTerms(s, r2.success({ items }))).toBe(s);
  });

  it('glossaryTerms accepts only the answer of its latest request', () => {
    const r2 = requestOf(getGlossaryTerms('/en/glossary'));
    const r3 = requestOf(getGlossaryTerms('/de/glossar'));
    const r4 = requestOf(getGlossaryTerms('/en/glossary'));
    let s = glossaryTerms(undefined, r2.pending);
    s = glossaryTerms(s, r3.pending);
    s = glossaryTerms(s, r4.pending);
    expect(glossaryTerms(s, r2.fail())).toBe(s);
    s = glossaryTerms(s, r4.success({ items: byLetter }));
    expect(s).toMatchObject({ path: '/en/glossary', items: byLetter });
    expect(glossaryTerms(s, r2.success({ items: {} }))).toBe(s);
  });
});
