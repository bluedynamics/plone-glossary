import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { renderToString } from 'react-dom/server';
import {
  createRoutesStub,
  createStaticHandler,
  createStaticRouter,
  Outlet,
  StaticRouterProvider,
  useFetcher,
} from 'react-router';
import config from '@plone/registry';
import {
  ActivationContext,
  createActivationRegistry,
} from '@bluedynamics/plone-glossary-core/react';
import GlossaryTermsLoader from './GlossaryTermsLoader';
import { useLoadedTerms, type LoadedTerms } from './termsStore';
import {
  answerFor,
  fixtureContent,
  ITEMS,
  ItemsProbe,
  stubApp,
  stubFetch,
  type Page,
  type ProbeRender,
} from './test-utils';

let page: Page;
let log: ProbeRender[];

beforeEach(() => {
  page = { session: null, content: fixtureContent };
  log = [];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete config.settings['glossary'];
});

/** Lets pending promises, timers of zero, and React's updates settle. */
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));

/** Renders the stub at `path` with the loader and a probe of the items. */
async function renderAt(path: string, { strict = false } = {}) {
  const app = stubApp(
    page,
    <>
      <GlossaryTermsLoader />
      <ItemsProbe log={log} />
    </>,
  );
  const ui = <app.Stub initialEntries={[path]} />;
  render(strict ? <StrictMode>{ui}</StrictMode> : ui);
  await screen.findByText('Page content');
  return app;
}

const items = () => screen.getByTestId('items').textContent;

describe('GlossaryTermsLoader', () => {
  it('loads the terms of the navigation root once after the first render', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await settle();
    expect(server.urls()).toEqual(['/@glossary-tooltip-terms/en']);
  });

  it('asks for the site root without a path after the prefix', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/about');
    await waitFor(() => expect(items()).toBe('Climate'));
    expect(server.urls()).toEqual(['/@glossary-tooltip-terms']);
  });

  it('makes no request in the server render', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const handler = createStaticHandler([
      {
        id: 'root',
        path: '/',
        loader: () => ({
          content: fixtureContent('/en/page'),
          glossarySession: null,
          locale: 'en',
        }),
        Component: Outlet,
        children: [
          {
            path: '*',
            Component: () => (
              <>
                <p>Page content</p>
                <GlossaryTermsLoader />
                <ItemsProbe log={log} />
              </>
            ),
          },
        ],
      },
    ]);
    const context = await handler.query(
      new Request('http://localhost/en/page'),
    );
    if (context instanceof Response) throw new Error('no context');
    const html = renderToString(
      <StaticRouterProvider
        router={createStaticRouter(handler.dataRoutes, context)}
        context={context}
      />,
    );
    expect(html).toContain('Page content');
    expect(html).toContain('no terms');
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('loads nothing on a route outside the tooltip routes', async () => {
    config.settings['glossary'] = { tooltipRoutes: ['/de/*'] };
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/en/page');
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
    expect(items()).toBe('no terms');
  });

  it('bypasses caches with a parameter when the page has a session marker', async () => {
    page.session = 'admin';
    const server = stubFetch((url) => answerFor(url, 'admin'));
    await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    expect(server.urls()).toEqual([
      expect.stringMatching(
        /^\/@glossary-tooltip-terms\/en\?glossary-uncached=[\w.]+$/,
      ),
    ]);
  });

  it('adds no parameter without a session marker', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/en/page');
    await waitFor(() => expect(server.fetch).toHaveBeenCalled());
    expect(server.urls()[0]).not.toContain('glossary-uncached');
  });

  it('loads again only when the navigation root changes', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.navigate('/en/other'));
    await settle();
    expect(server.urls()).toEqual(['/@glossary-tooltip-terms/en']);
    await act(() => controls.navigate('/de/seite'));
    await settle();
    expect(server.urls()).toEqual([
      '/@glossary-tooltip-terms/en',
      '/@glossary-tooltip-terms/de',
    ]);
    expect(items()).toBe('Climate');
  });

  it('loads again when the marker changes, and shows no terms until the answer', async () => {
    page.session = 'admin';
    const server = stubFetch();
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(server.requests).toHaveLength(1));
    await act(async () =>
      server.requests[0]!.answer(answerFor(server.urls()[0]!, 'admin')),
    );
    await waitFor(() => expect(items()).toBe('Climate'));

    // Another login, seen in the root loader data of the next page.
    page.session = 'member';
    log.length = 0;
    await act(() => controls.navigate('/en/other'));
    await waitFor(() => expect(server.requests).toHaveLength(2));
    expect(server.urls()[1]).toMatch(
      /^\/@glossary-tooltip-terms\/en\?glossary-uncached=/,
    );
    const beforeAnswer = log.filter(({ session }) => session === 'member');
    expect(beforeAnswer.length).toBeGreaterThan(0);
    expect(beforeAnswer.every(({ items }) => items === null)).toBe(true);
    expect(items()).toBe('no terms');

    await act(async () =>
      server.requests[1]!.answer(answerFor(server.urls()[1]!, 'member')),
    );
    await waitFor(() => expect(items()).toBe('Climate'));
  });

  // After a login expired, Aurora's page shows no marker, while the route
  // may still name the token's user: the answer is not shown, and the loader
  // does not ask again for the same navigation root and marker.
  it('does not show an answer of another session, and does not ask again', async () => {
    const server = stubFetch((url) => answerFor(url, 'admin'));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(server.requests).toHaveLength(1));
    await settle();
    expect(items()).toBe('no terms');
    await act(() => controls.navigate('/en/other'));
    await settle();
    expect(server.requests).toHaveLength(1);
    expect(items()).toBe('no terms');
  });

  it('drops the answer for a navigation root that the reader has left', async () => {
    const server = stubFetch();
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(server.requests).toHaveLength(1));
    await act(() => controls.navigate('/de/seite'));
    await waitFor(() => expect(server.requests).toHaveLength(2));
    // The request for /en is aborted when the reader leaves it.
    expect(server.requests[0]!.signal?.aborted).toBe(true);
    expect(server.requests[1]!.signal?.aborted).toBe(false);
    await act(async () =>
      server.requests[1]!.answer(answerFor(server.urls()[1]!, null)),
    );
    await waitFor(() => expect(items()).toBe('Climate'));
    // The late answer for /en replaces nothing.
    await act(async () =>
      server.requests[0]!.answer(answerFor(server.urls()[0]!, null)),
    );
    await settle();
    expect(items()).toBe('Climate');
  });

  describe('drops the late answer of a request made before the marker changed', () => {
    const OTHER = [{ term: 'Weather', definition: ['<p>The air today.</p>'] }];
    let stored: (LoadedTerms | null)[];

    function StoreProbe() {
      stored.push(useLoadedTerms());
      return null;
    }

    /** Renders `/en/page` with the marker `session`, its request still open. */
    async function renderPending(session: string | null) {
      page.session = session;
      stored = [];
      const server = stubFetch();
      const app = stubApp(
        page,
        <>
          <GlossaryTermsLoader />
          <ItemsProbe log={log} />
          <StoreProbe />
        </>,
      );
      render(<app.Stub initialEntries={['/en/page']} />);
      await screen.findByText('Page content');
      await waitFor(() => expect(server.requests).toHaveLength(1));
      return { server, controls: app.controls };
    }

    it('from another login', async () => {
      const { server, controls } = await renderPending('admin');
      // Another login, seen in the root loader data of the next page, while
      // the request of the first login is still open.
      page.session = 'member';
      await act(() => controls.navigate('/en/other'));
      await waitFor(() => expect(server.requests).toHaveLength(2));
      expect(server.requests[0]!.signal?.aborted).toBe(true);
      await act(async () =>
        server.requests[1]!.answer(answerFor(server.urls()[1]!, 'member')),
      );
      await waitFor(() => expect(items()).toBe('Climate'));

      await act(async () =>
        server.requests[0]!.answer(answerFor(server.urls()[0]!, 'admin')),
      );
      await settle();
      expect(items()).toBe('Climate');
      expect(stored.at(-1)).toEqual({
        path: '/en',
        session: 'member',
        items: ITEMS,
      });
    });

    // Terms requested without a login may be shown in any session, so the
    // late answer carries other terms, which would show on the page.
    it('from the time before a login', async () => {
      const { server, controls } = await renderPending(null);
      page.session = 'admin';
      await act(() => controls.navigate('/en/other'));
      await waitFor(() => expect(server.requests).toHaveLength(2));
      expect(server.requests[0]!.signal?.aborted).toBe(true);
      expect(server.urls()[1]).toMatch(/glossary-uncached=/);
      await act(async () =>
        server.requests[1]!.answer(answerFor(server.urls()[1]!, 'admin')),
      );
      await waitFor(() => expect(items()).toBe('Climate'));

      await act(async () =>
        server.requests[0]!.answer({
          ...answerFor(server.urls()[0]!, null),
          items: OTHER,
        }),
      );
      await settle();
      expect(items()).toBe('Climate');
      expect(stored.at(-1)).toEqual({
        path: '/en',
        session: 'admin',
        items: ITEMS,
      });
    });
  });

  it('keeps the terms through a page that is no tooltip route', async () => {
    config.settings['glossary'] = { tooltipRoutes: ['/en/page', '/en/next'] };
    const server = stubFetch((url) => answerFor(url, null));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.navigate('/en/plain'));
    await settle();
    expect(items()).toBe('no terms');
    await act(() => controls.navigate('/en/next'));
    await settle();
    expect(items()).toBe('Climate');
    expect(server.urls()).toEqual(['/@glossary-tooltip-terms/en']);
  });

  it('drops an answer whose path is not the navigation root it asked for', async () => {
    const server = stubFetch();
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(server.requests).toHaveLength(1));
    await act(async () =>
      server.requests[0]!.answer(answerFor(server.urls()[0]!, null)),
    );
    await waitFor(() => expect(items()).toBe('Climate'));
    // The answer of the next request names another path: it replaces nothing.
    await act(() => controls.revalidate());
    await waitFor(() => expect(server.requests).toHaveLength(2));
    await act(async () =>
      server.requests[1]!.answer({ path: '/de', session: null, items: [] }),
    );
    await settle();
    expect(items()).toBe('Climate');
  });

  it('loads again after an action that a fetcher submits, with the same address', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const { controls, actions } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.submitFetcher());
    await settle();
    expect(actions).toHaveLength(1);
    expect(server.urls()).toEqual([
      '/@glossary-tooltip-terms/en',
      '/@glossary-tooltip-terms/en',
    ]);
    expect(items()).toBe('Climate');
  });

  it('loads again when the page revalidates its data', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.revalidate());
    await settle();
    expect(server.urls()).toEqual([
      '/@glossary-tooltip-terms/en',
      '/@glossary-tooltip-terms/en',
    ]);
  });

  // A limit: a form's submission navigates, and React Router renders its
  // states in transitions, which may skip them, so the loader cannot tell it
  // from a navigation. A fetcher of the terms would have been loaded again.
  // Aurora's public pages submit with fetchers; its forms that write, such
  // as the edit form and the login, are outside the public layout, where the
  // loader unmounts and loads again when the reader comes back.
  it('does not load again after a form submission that stays in the navigation root', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const { controls, actions } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.submitPage());
    await settle();
    expect(actions).toHaveLength(1);
    expect(server.urls()).toEqual(['/@glossary-tooltip-terms/en']);
    expect(items()).toBe('Climate');
  });

  it('loads again when the reader comes back from a page outside the public layout', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.navigate('/edit'));
    await screen.findByText('Edit form');
    await act(() => controls.navigate('/en/page'));
    await waitFor(() => expect(items()).toBe('Climate'));
    expect(server.urls()).toEqual([
      '/@glossary-tooltip-terms/en',
      '/@glossary-tooltip-terms/en',
    ]);
  });

  it('bypasses caches with a new value when it loads again after an action', async () => {
    page.session = 'admin';
    const server = stubFetch((url) => answerFor(url, 'admin'));
    const { controls } = await renderAt('/en/page');
    await waitFor(() => expect(items()).toBe('Climate'));
    await act(() => controls.submitFetcher());
    await settle();
    const [first, second] = server.urls();
    expect(second).toMatch(
      /^\/@glossary-tooltip-terms\/en\?glossary-uncached=/,
    );
    expect(second).not.toBe(first);
  });

  describe('keeps the page readable, without terms and without the error boundary,', () => {
    async function expectReadable() {
      await settle();
      expect(screen.getByText('Page content')).toBeInTheDocument();
      expect(screen.queryByText('Error boundary')).not.toBeInTheDocument();
      expect(items()).toBe('no terms');
    }

    it('when the route answers with an error, as when a loader throws', async () => {
      const server = stubFetch();
      await renderAt('/en/page');
      await waitFor(() => expect(server.requests).toHaveLength(1));
      await act(async () =>
        server.requests[0]!.answer('Internal Server Error', 500),
      );
      await expectReadable();
    });

    it('when fetch rejects, as on a network error', async () => {
      const server = stubFetch();
      await renderAt('/en/page');
      await waitFor(() => expect(server.requests).toHaveLength(1));
      await act(async () =>
        server.requests[0]!.fail(new TypeError('Failed to fetch')),
      );
      await expectReadable();
    });

    it('when the answer is no JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('<html></html>', { status: 200 })),
      );
      await renderAt('/en/page');
      await expectReadable();
    });

    it.each([
      ['null', null],
      ['a list', [ITEMS]],
      ['a string', 'terms'],
      ['no path', { session: null, items: ITEMS }],
      ['a path that is no string', { path: 1, session: null, items: ITEMS }],
      [
        'a session that is no string',
        { path: '/en', session: 1, items: ITEMS },
      ],
      ['no session', { path: '/en', items: ITEMS }],
      ['items that are no list', { path: '/en', session: null, items: {} }],
    ])('when the answer is %s', async (_, body) => {
      stubFetch(() => body);
      await renderAt('/en/page');
      await expectReadable();
    });
  });

  it('loads nothing, and throws nothing, without content', async () => {
    page.content = () => undefined;
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/en/page');
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
    expect(screen.queryByText('Error boundary')).not.toBeInTheDocument();
    expect(items()).toBe('no terms');
  });

  it('clears the terms when it unmounts, as on a page outside the public layout', async () => {
    stubFetch((url) => answerFor(url, null));
    const stored: unknown[] = [];
    function StoreProbe() {
      stored.push(useLoadedTerms());
      return null;
    }
    const app = stubApp(page, <GlossaryTermsLoader />, <StoreProbe />);
    render(<app.Stub initialEntries={['/en/page']} />);
    await waitFor(() =>
      expect(stored.at(-1)).toEqual({
        path: '/en',
        session: undefined,
        items: ITEMS,
      }),
    );
    await act(() => app.controls.navigate('/edit'));
    await screen.findByText('Edit form');
    expect(stored.at(-1)).toBeNull();
  });

  it('configures the activation of the occurrences with the two settings', async () => {
    config.settings['glossary'] = {
      matchOnlyFirstOccurrence: true,
      tooltipRootSelector: '#content',
    };
    stubFetch((url) => answerFor(url, null));
    const registry = createActivationRegistry();
    const configure = vi.spyOn(registry, 'configure');
    const app = stubApp(page, <GlossaryTermsLoader />);
    render(
      <ActivationContext.Provider value={registry}>
        <app.Stub initialEntries={['/en/page']} />
      </ActivationContext.Provider>,
    );
    // The loader configures in an effect, which may run after the page shows.
    await waitFor(() =>
      expect(configure).toHaveBeenCalledWith({
        matchOnlyFirstOccurrence: true,
        tooltipRootSelector: '#content',
      }),
    );
  });

  // Aurora hydrates inside StrictMode, which runs each effect twice in
  // development: the first request is aborted, the second one counts.
  it('shows the terms of the request that counts under StrictMode', async () => {
    const server = stubFetch((url) => answerFor(url, null));
    await renderAt('/en/page', { strict: true });
    await waitFor(() => expect(items()).toBe('Climate'));
    const live = server.requests.filter(({ signal }) => !signal?.aborted);
    expect(live.map(({ url }) => url)).toEqual(['/@glossary-tooltip-terms/en']);
  });
});

// The reason why the loader requests the route with `fetch` and not with a
// fetcher of React Router: a fetcher whose load fails renders the nearest
// error boundary in React Router 8.5.0, which would replace the page. If this
// test fails, a fetcher would keep the page, and the loader could use one.
describe('a fetcher of React Router', () => {
  it('renders the error boundary when its load fails', async () => {
    function Fetching() {
      const fetcher = useFetcher();
      const { load } = fetcher;
      useEffect(() => {
        void load('/@glossary-tooltip-terms/en');
      }, [load]);
      return null;
    }
    const Stub = createRoutesStub([
      {
        id: 'root',
        path: '/',
        loader: () => ({ content: fixtureContent('/en/page') }),
        Component: Outlet,
        ErrorBoundary: () => <p>Error boundary</p>,
        HydrateFallback: () => null,
        children: [
          {
            path: '@glossary-tooltip-terms/*',
            loader: () => {
              throw new Error('failed');
            },
          },
          {
            path: '*',
            Component: () => (
              <>
                <p>Page content</p>
                <Fetching />
              </>
            ),
          },
        ],
      },
    ]);
    render(<Stub initialEntries={['/en/page']} />);
    expect(await screen.findByText('Error boundary')).toBeInTheDocument();
    expect(screen.queryByText('Page content')).not.toBeInTheDocument();
  });
});
