import config from '@plone/volto/registry';
import { nonContentRoutes } from '@plone/volto/config/NonContentRoutes';
import { getGlossaryTerms } from './actions';
import { glossaryTerms } from './reducers';
import { glossaryAsyncPropsExtender } from './ssr';
import { jwt, makeVoltoStore, voltoReducer } from './test-utils';

const globals = globalThis as { __SERVER__?: boolean | undefined };
const original = globals.__SERVER__;
const originalRoutes = config.settings.nonContentRoutes;

beforeEach(() => {
  globals.__SERVER__ = true;
  config.settings.nonContentRoutes = nonContentRoutes;
});
afterEach(() => {
  globals.__SERVER__ = original;
  config.settings.nonContentRoutes = originalRoutes;
});

const run = async (
  type: string,
  dispatch = vi.fn(),
  pathname = '/en/glossary',
) => {
  const store = {
    dispatch,
    getState: () => ({ content: { data: { '@type': type } } }),
  };
  const items = glossaryAsyncPropsExtender.extend([
    { key: 'content', promise: async () => 'content-result' },
    { key: 'other', promise: async () => 1 },
  ]);
  const result = await items
    .find((i) => i.key === 'content')!
    .promise({ store, location: { pathname } });
  return { store, items, result };
};

describe('glossaryAsyncPropsExtender', () => {
  it('loads the glossary terms after the content of a Glossary (F15)', async () => {
    const { store, result } = await run('Glossary');
    expect(store.dispatch).toHaveBeenCalledWith(
      getGlossaryTerms('/en/glossary'),
    );
    expect(result).toBe('content-result');
  });

  it('waits for the terms and their filtered definitions, requested once each (R106)', async () => {
    const reducer = voltoReducer({ glossaryTerms });
    const store = makeVoltoStore(reducer);
    const getState = store.getState;
    const withContent = {
      ...store,
      getState: () => ({
        ...getState(),
        content: { data: { '@type': 'Glossary' } },
      }),
    };
    const [content] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 'content-result' },
    ]);
    let done = false;
    const loading = Promise.resolve(
      content.promise({
        store: withContent,
        location: { pathname: '/en/glossary' },
      }),
    ).then((result) => {
      done = true;
      return result;
    });
    await vi.waitFor(() => expect(store.paths()).toHaveLength(2));
    expect(store.paths()).toEqual([
      '/en/glossary/@glossary_terms',
      '/en/glossary/@tooltip_terms',
    ]);
    store.answer(0, {
      result: {
        items: { K: [{ title: 'Klima', definition: '<p>raw</p>' }] },
      },
    });
    await new Promise((resolve) => setTimeout(resolve));
    // The page waits for the second answer too.
    expect(done).toBe(false);
    store.answer(1, {
      result: { items: [{ term: 'Klima', definition: ['<p>filtered</p>'] }] },
    });
    expect(await loading).toBe('content-result');
    expect(store.getState().glossaryTerms.items).toEqual({
      K: [{ title: 'Klima', definitions: ['<p>filtered</p>'] }],
    });
    expect(store.paths()).toHaveLength(2);
  });

  it('renders the page without the list when one of the two requests fails (R106)', async () => {
    const reducer = voltoReducer({ glossaryTerms });
    const store = makeVoltoStore(reducer);
    const getState = store.getState;
    const [content] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 'content-result' },
    ]);
    const loading = Promise.resolve(
      content.promise({
        store: {
          ...store,
          getState: () => ({
            ...getState(),
            content: { data: { '@type': 'Glossary' } },
          }),
        },
        location: { pathname: '/en/glossary' },
      }),
    );
    await vi.waitFor(() => expect(store.paths()).toHaveLength(2));
    store.answer(0, { result: { items: {} } });
    store.answer(1, { error: new Error('502') });
    expect(await loading).toBe('content-result');
    expect(store.getState().glossaryTerms).toMatchObject({
      loaded: true,
      loading: false,
    });
    expect(store.getState().glossaryTerms.error).toBeTruthy();
  });

  it('leaves nothing of a failed request in the state that goes into the page (I1)', async () => {
    const store = makeVoltoStore(voltoReducer({ glossaryTerms }));
    const getState = store.getState;
    const [content] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 'content-result' },
    ]);
    const loading = Promise.resolve(
      content.promise({
        store: {
          ...store,
          getState: () => ({
            ...getState(),
            content: { data: { '@type': 'Glossary' } },
          }),
        },
        location: { pathname: '/en/glossary' },
      }),
    );
    await vi.waitFor(() => expect(store.paths()).toHaveLength(2));
    // As the API client of Volto's server rejects for an answer 500.
    store.answer(0, {
      error: Object.assign(new Error('Internal Server Error'), {
        response: {
          req: {
            url: 'http://backend.internal:8080/Plone/en/glossary/@glossary_terms',
            headers: { authorization: 'Bearer token-of-the-reader' },
          },
          headers: { server: 'waitress' },
          text: 'Traceback (most recent call last):',
        },
      }),
    });
    expect(await loading).toBe('content-result');
    expect(store.getState().glossaryTerms.error).toBe(true);
    const serialized = JSON.stringify(store.getState());
    for (const part of [
      'backend.internal',
      'Bearer',
      'waitress',
      'Traceback',
    ]) {
      expect(serialized).not.toContain(part);
    }
  });

  it('requests the terms for the session of the page request (R103)', async () => {
    const dispatch = vi.fn();
    const store = {
      dispatch,
      getState: () => ({
        content: { data: { '@type': 'Glossary' } },
        userSession: { token: jwt({ sub: 'admin', exp: 1 }) },
      }),
    };
    const [content] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 'content-result' },
    ]);
    await content.promise({ store, location: { pathname: '/en/glossary' } });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/en/glossary', session: 'admin' }),
    );
  });

  it('requests past caches for a logged-in page request, and not without a login (R107)', async () => {
    const paths = async (token?: string) => {
      const dispatch = vi.fn();
      const store = {
        dispatch,
        getState: () => ({
          content: { data: { '@type': 'Glossary' } },
          userSession: { token },
        }),
      };
      const [content] = glossaryAsyncPropsExtender.extend([
        { key: 'content', promise: async () => 'content-result' },
      ]);
      await content.promise({ store, location: { pathname: '/en/glossary' } });
      return dispatch.mock.calls[0][0].request.map(
        (request: { path: string }) => request.path,
      );
    };
    expect(await paths(jwt({ sub: 'admin', exp: 1 }))).toEqual([
      expect.stringMatching(
        /^\/en\/glossary\/@glossary_terms\?glossary-uncached=[^&]+$/,
      ),
      expect.stringMatching(
        /^\/en\/glossary\/@tooltip_terms\?glossary-uncached=[^&]+$/,
      ),
    ]);
    expect(await paths()).toEqual([
      '/en/glossary/@glossary_terms',
      '/en/glossary/@tooltip_terms',
    ]);
  });

  it.each([
    '/en/glossary/edit',
    '/en/glossary/contents',
    '/en/glossary/sharing',
  ])('does not load the terms on the CMS route %s (C19)', async (pathname) => {
    const { store, result } = await run('Glossary', vi.fn(), pathname);
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(result).toBe('content-result');
  });

  it('does nothing for other content types', async () => {
    const { store, result } = await run('Document');
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(result).toBe('content-result');
  });

  it('does nothing in the browser (R36)', async () => {
    globals.__SERVER__ = false;
    const { store, result } = await run('Glossary');
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(result).toBe('content-result');
  });

  it('returns exactly what the original returned in the browser', () => {
    globals.__SERVER__ = false;
    const original = vi.fn(() => false);
    const [item] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: original },
    ]);
    const options = {
      store: { dispatch: vi.fn(), getState: () => ({}) },
      location: { pathname: '/x' },
    };
    expect(item.promise(options)).toBe(false);
    expect(original).toHaveBeenCalledWith(options);
  });

  it('keys the terms on the @id of the content, not the location', async () => {
    const store = {
      dispatch: vi.fn(),
      getState: () => ({
        content: {
          data: {
            '@type': 'Glossary',
            '@id': 'http://localhost:3000/de/glossar',
          },
        },
      }),
    };
    const [item] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 1 },
    ]);
    await item.promise({ store, location: { pathname: '/en/other' } });
    expect(store.dispatch).toHaveBeenCalledWith(
      getGlossaryTerms('/de/glossar'),
    );
  });

  it('does nothing when __SERVER__ is not defined', async () => {
    delete globals.__SERVER__;
    const { store } = await run('Glossary');
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('reads the content type after the content has loaded', async () => {
    let type = 'Document';
    const store = {
      dispatch: vi.fn(),
      getState: () => ({ content: { data: { '@type': type } } }),
    };
    const [item] = glossaryAsyncPropsExtender.extend([
      {
        key: 'content',
        promise: async () => {
          type = 'Glossary';
        },
      },
    ]);
    await item.promise({ store, location: { pathname: '/en/glossary' } });
    expect(store.dispatch).toHaveBeenCalledTimes(1);
  });

  it('does not fail the content item when loading the terms fails', async () => {
    const { result } = await run(
      'Glossary',
      vi.fn().mockRejectedValue(new Error('boom')),
    );
    expect(result).toBe('content-result');
  });

  it('lets a failing content item fail', async () => {
    const [item] = glossaryAsyncPropsExtender.extend([
      {
        key: 'content',
        promise: async () => {
          throw new Error('no content');
        },
      },
    ]);
    const store = { dispatch: vi.fn(), getState: () => ({}) };
    await expect(
      item.promise({ store, location: { pathname: '/x' } }),
    ).rejects.toThrow('no content');
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('copes with a store without content data', async () => {
    const [item] = glossaryAsyncPropsExtender.extend([
      { key: 'content', promise: async () => 1 },
    ]);
    const store = { dispatch: vi.fn(), getState: () => ({}) };
    await item.promise({ store, location: { pathname: '/x' } });
    expect(store.dispatch).not.toHaveBeenCalled();
  });

  it('leaves other items and a missing content item alone', () => {
    const other = { key: 'other', promise: async () => 1 };
    expect(glossaryAsyncPropsExtender.extend([other])[0]).toBe(other);
    expect(glossaryAsyncPropsExtender.extend([])).toEqual([]);
  });

  it('is registered for all routes', () => {
    expect(glossaryAsyncPropsExtender.path).toBe('/');
  });
});
