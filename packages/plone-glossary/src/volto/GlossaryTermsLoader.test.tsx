import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import type { ComponentType } from 'react';
import config from '@plone/volto/registry';
import {
  ActivationContext,
  createActivationRegistry,
  GlossaryTrigger,
} from '@bluedynamics/plone-glossary-core/react';
import { getTooltipTerms } from './actions';
import { GET_GLOSSARY_TOOLTIP_TERMS } from './constants';
import GlossaryTermsLoader from './GlossaryTermsLoader';
import GlossaryText from './GlossaryText';
import { glossaryTooltipTerms, type TooltipTermsState } from './reducers';
import { contentWrites, jwt, makeState, makeStore } from './test-utils';

const mockStore = configureStore();

const content = (navroot: string) => ({
  '@components': {
    navroot: { navroot: { '@id': `http://localhost:8080/Plone${navroot}` } },
  },
});

function setup(
  props: { content?: unknown; pathname?: string },
  state: object = { glossaryTooltipTerms: { navroot: null } },
) {
  const store = mockStore(state);
  const ui = (p: typeof props) => (
    <Provider store={store}>
      <GlossaryTermsLoader pathname="/de/page" {...p} />
    </Provider>
  );
  const view = render(ui(props));
  return { store, rerender: (p: typeof props) => view.rerender(ui(p)) };
}

afterEach(() => {
  cleanup();
  delete config.settings.glossary;
});

describe('GlossaryTermsLoader', () => {
  it('loads terms for the navigation root of the content', () => {
    const { store } = setup({ content: content('/de') });
    expect(store.getActions()).toEqual([getTooltipTerms('/de')]);
  });

  it('does not load again for the same navigation root', () => {
    const { store } = setup({ content: content('/de') }, makeState());
    expect(store.getActions()).toEqual([]);
  });

  it('loads terms again when the navigation root changes', () => {
    const { store, rerender } = setup({ content: content('/de') });
    rerender({ content: content('/en') });
    expect(store.getActions()).toEqual([
      getTooltipTerms('/de'),
      getTooltipTerms('/en'),
    ]);
  });

  it('loads from the site root when the content has no navigation root', () => {
    const { store } = setup({ content: {} });
    expect(store.getActions()).toEqual([getTooltipTerms('')]);
  });

  it.each([[null], [undefined]])(
    'does not load while there is no content (%s)',
    (noContent) => {
      const { store } = setup({ content: noContent });
      expect(store.getActions()).toEqual([]);
    },
  );

  it('renders and loads on every route when no route pattern can be parsed', () => {
    config.settings.glossary = { tooltipRoutes: ['/(?<x>y)', '/:a(?=b)'] };
    const { store } = setup({ content: content('/de') });
    expect(store.getActions()).toEqual([getTooltipTerms('/de')]);
  });

  it('does not load outside the tooltip routes', () => {
    config.settings.glossary = { tooltipRoutes: ['/documentation'] };
    const { store } = setup({ content: content('/de'), pathname: '/news' });
    expect(store.getActions()).toEqual([]);
  });

  it('does not load on a CMS UI route', () => {
    const { store } = setup({
      content: content('/de'),
      pathname: '/de/page/edit',
    });
    expect(store.getActions()).toEqual([]);
  });

  it('configures the activation registry from the settings', () => {
    config.settings.glossary = {
      matchOnlyFirstOccurrence: true,
      tooltipRootSelector: '#content',
    };
    const registry = createActivationRegistry();
    const configure = vi.spyOn(registry, 'configure');
    render(
      <ActivationContext.Provider value={registry}>
        <Provider store={mockStore(makeState())}>
          <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
        </Provider>
      </ActivationContext.Provider>,
    );
    expect(configure).toHaveBeenCalledWith({
      matchOnlyFirstOccurrence: true,
      tooltipRootSelector: '#content',
    });
  });
});

describe('GlossaryTermsLoader with a real store', () => {
  interface State {
    glossaryTooltipTerms: TooltipTermsState;
    unrelated: number;
  }
  const reducer = (state: State | undefined, action: { type: string }) => ({
    glossaryTooltipTerms: glossaryTooltipTerms(
      state?.glossaryTooltipTerms,
      action,
    ),
    unrelated: (state?.unrelated ?? 0) + (action.type === 'UNRELATED' ? 1 : 0),
  });
  const flush = () => act(() => Promise.resolve());

  function page(store: ReturnType<typeof makeStore>, navroot = '/de') {
    return (
      <Provider store={store as never}>
        <GlossaryTermsLoader pathname="/de/page" content={content(navroot)} />
        <main>
          <p>
            <GlossaryText text="Das Klima" />
          </p>
        </main>
      </Provider>
    );
  }

  /** Renders again and dispatches other actions, as a page does. */
  async function liveOn(
    store: ReturnType<typeof makeStore>,
    rerender: (ui: React.ReactElement) => void,
  ) {
    for (let i = 0; i < 3; i += 1) {
      rerender(page(store));
      act(() => {
        store.dispatch({ type: 'UNRELATED' });
      });
      await flush();
    }
  }

  it('requests once and shows no error when the request fails', async () => {
    const store = makeStore(reducer, () => ({ error: new Error('500') }));
    const { container, rerender } = render(page(store));
    await flush();
    await liveOn(store, rerender);
    expect(store.requests).toHaveLength(1);
    expect(store.getState().glossaryTooltipTerms).toMatchObject({
      navroot: '/de',
      loaded: true,
    });
    expect(container.textContent).toBe('Das Klima');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('requests once while the request never answers', async () => {
    const store = makeStore(reducer);
    const { container, rerender } = render(page(store));
    await liveOn(store, rerender);
    expect(store.requests).toHaveLength(1);
    expect(store.getState().glossaryTooltipTerms).toMatchObject({
      loading: true,
    });
    expect(container.textContent).toBe('Das Klima');
  });

  it('ignores a late answer for the previous navigation root', async () => {
    const store = makeStore(reducer);
    const { rerender } = render(page(store, '/de'));
    rerender(page(store, '/en'));
    expect(store.requests.map((r) => r.navroot)).toEqual(['/de', '/en']);
    act(() => {
      store.answer(0, {
        result: { items: [{ term: 'Klima', definition: ['<p>d</p>'] }] },
      });
    });
    expect(store.getState().glossaryTooltipTerms).toMatchObject({
      navroot: '/en',
      loading: true,
      items: [],
    });
    act(() => {
      store.answer(1, { result: { items: [] } });
    });
    expect(store.getState().glossaryTooltipTerms).toMatchObject({
      navroot: '/en',
      loaded: true,
    });
  });

  it('requests once in StrictMode', () => {
    const store = makeStore(reducer);
    render(<StrictMode>{page(store)}</StrictMode>);
    expect(store.requests).toHaveLength(1);
  });

  it('requests once when two loaders are installed', () => {
    const store = makeStore(reducer);
    render(
      <Provider store={store as never}>
        <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
        <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
      </Provider>,
    );
    expect(store.requests).toHaveLength(1);
  });
});

describe('GlossaryTermsLoader after a write in this browser', () => {
  interface State {
    router: { location: { pathname: string } };
    content: { data: unknown };
    intl: { locale: string };
    glossaryTooltipTerms: TooltipTermsState;
  }
  // The parts of Volto's state that GlossaryText reads, for /de/page.
  const reducer = (state: State | undefined, action: { type: string }) => ({
    router: { location: { pathname: '/de/page' } },
    content: { data: content('/de') },
    intl: { locale: 'de' },
    glossaryTooltipTerms: glossaryTooltipTerms(
      state?.glossaryTooltipTerms,
      action,
    ),
  });
  const klima = { term: 'Klima', definition: ['<p>Wetter über Jahre</p>'] };
  const wetter = { term: 'Wetter', definition: ['<p>Zustand der Luft</p>'] };

  type Store = ReturnType<typeof makeStore<State>>;
  const termRequests = (store: Store) =>
    store.requests.filter((r) => r.type === GET_GLOSSARY_TOOLTIP_TERMS);
  const indexOf = (store: Store, request: object) =>
    store.requests.indexOf(request as never);

  function page(
    store: Store,
    props: { content?: unknown; pathname?: string } = {},
  ) {
    return (
      <Provider store={store as never}>
        <GlossaryTermsLoader
          pathname="/de/page"
          content={content('/de')}
          {...props}
        />
        <main>
          <p>
            <GlossaryText text="Das Klima und das Wetter" />
          </p>
        </main>
      </Provider>
    );
  }

  /**
   * A page whose terms have loaded with `klima`, once its occurrence is
   * active: the activation runs in a later frame, so wait for it inside act.
   */
  async function loadedPage() {
    const store = makeStore(reducer);
    const view = render(page(store));
    act(() => {
      store.answer(0, { result: { items: [klima] } });
    });
    await screen.findByRole('button', { name: 'Klima' });
    return {
      store,
      rerender: (props: { content?: unknown; pathname?: string } = {}) =>
        view.rerender(page(store, props)),
    };
  }

  /** Dispatches a write as Volto does and answers it with `outcome`. */
  function write(
    store: Store,
    outcome: { result: unknown } | { error: unknown } = { result: {} },
    action = contentWrites[0][1](),
  ) {
    act(() => {
      store.dispatch(action);
    });
    act(() => {
      store.answer(indexOf(store, action), outcome);
    });
  }

  /** Answers the latest request for the terms. */
  function answerTerms(
    store: Store,
    outcome: { result: unknown } | { error: unknown },
  ) {
    act(() => {
      store.answer(indexOf(store, termRequests(store).at(-1)!), outcome);
    });
  }

  beforeEach(() => {
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: GlossaryTrigger as ComponentType,
    });
  });

  it.each(contentWrites)(
    'requests the terms again once after a %s succeeded',
    async (_name, action) => {
      const { store, rerender } = await loadedPage();
      const writeAction = action();
      act(() => {
        store.dispatch(writeAction);
      });
      // Nothing while the write is pending.
      expect(termRequests(store)).toHaveLength(1);
      act(() => {
        store.answer(indexOf(store, writeAction), { result: {} });
      });
      expect(termRequests(store)).toEqual([
        getTooltipTerms('/de'),
        getTooltipTerms('/de'),
      ]);
      for (let i = 0; i < 3; i += 1) {
        rerender();
        await act(() => Promise.resolve());
      }
      expect(termRequests(store)).toHaveLength(2);
    },
  );

  it('requests nothing after a write that failed', async () => {
    const { store } = await loadedPage();
    write(store, { error: new Error('409') });
    expect(termRequests(store)).toHaveLength(1);
    write(store);
    expect(termRequests(store)).toHaveLength(2);
  });

  it('gives a new term its trigger and takes it from a deleted one', async () => {
    const { store } = await loadedPage();
    expect(await screen.findByRole('button', { name: 'Klima' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Wetter' })).toBeNull();
    write(store);
    expect(termRequests(store)).toHaveLength(2);
    answerTerms(store, { result: { items: [klima, wetter] } });
    expect(await screen.findByRole('button', { name: 'Wetter' })).toBeTruthy();
    write(store, { result: {} }, contentWrites[2][1]());
    expect(termRequests(store)).toHaveLength(3);
    answerTerms(store, { result: { items: [wetter] } });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Klima' })).toBeNull(),
    );
    expect(screen.getByRole('button', { name: 'Wetter' })).toBeTruthy();
  });

  it('keeps the tooltips while the terms load again and when that fails', async () => {
    const { store } = await loadedPage();
    const trigger = await screen.findByRole('button', { name: 'Klima' });
    write(store);
    expect(termRequests(store)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Klima' })).toBe(trigger);
    answerTerms(store, { error: new Error('502') });
    await act(() => Promise.resolve());
    expect(screen.getByRole('button', { name: 'Klima' })).toBe(trigger);
  });

  it('does not retry a failed reload until the next write', async () => {
    const { store, rerender } = await loadedPage();
    write(store);
    answerTerms(store, { error: new Error('502') });
    for (let i = 0; i < 3; i += 1) {
      rerender();
      await act(() => Promise.resolve());
    }
    expect(termRequests(store)).toHaveLength(2);
    write(store);
    expect(termRequests(store)).toHaveLength(3);
  });

  it('starts one more request after the answer when a write succeeds during a reload', async () => {
    const { store } = await loadedPage();
    write(store);
    write(store, { result: {} }, contentWrites[1][1]());
    // No second request while the first one is open.
    expect(termRequests(store)).toHaveLength(2);
    answerTerms(store, { result: { items: [klima] } });
    expect(termRequests(store)).toHaveLength(3);
  });

  it('ignores a late answer after the navigation root changed and came back', async () => {
    const { store, rerender } = await loadedPage();
    write(store);
    const r2 = termRequests(store).at(-1)!;
    rerender({ content: content('/en') });
    write(store, { result: {} }, contentWrites[1][1]());
    rerender();
    const r4 = termRequests(store).at(-1)!;
    expect(termRequests(store).map((r) => r.navroot)).toEqual([
      '/de',
      '/de',
      '/en',
      '/de',
    ]);
    // The reload from before the second write answers late.
    act(() => {
      store.answer(indexOf(store, r2), { result: { items: [klima] } });
    });
    expect(store.getState().glossaryTooltipTerms.loading).toBe(true);
    // A write now waits for the open request instead of overlapping it.
    write(store, { result: {} }, contentWrites[2][1]());
    expect(termRequests(store)).toHaveLength(4);
    act(() => {
      store.answer(indexOf(store, r4), { result: { items: [klima, wetter] } });
    });
    expect(await screen.findByRole('button', { name: 'Wetter' })).toBeTruthy();
    expect(termRequests(store)).toHaveLength(5);
  });

  it('requests once after a write in StrictMode', async () => {
    const store = makeStore(reducer);
    render(<StrictMode>{page(store)}</StrictMode>);
    act(() => {
      store.answer(0, { result: { items: [klima] } });
    });
    await screen.findByRole('button', { name: 'Klima' });
    write(store);
    expect(termRequests(store)).toHaveLength(2);
  });

  it('requests once after a write when two loaders are installed', () => {
    const store = makeStore(reducer);
    render(
      <Provider store={store as never}>
        <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
        <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
      </Provider>,
    );
    act(() => {
      store.answer(0, { result: { items: [klima] } });
    });
    write(store);
    expect(termRequests(store)).toHaveLength(2);
  });

  it('requests once in StrictMode when the terms are stale before it mounts', async () => {
    const store = makeStore(reducer);
    store.dispatch(getTooltipTerms('/de'));
    store.answer(0, { result: { items: [klima] } });
    const action = contentWrites[0][1]();
    store.dispatch(action);
    store.answer(indexOf(store, action), { result: {} });
    render(<StrictMode>{page(store)}</StrictMode>);
    expect(termRequests(store)).toHaveLength(2);
    // The stored terms stay shown while the reload runs.
    await screen.findByRole('button', { name: 'Klima' });
  });

  it('waits for content before it requests again', async () => {
    const { store, rerender } = await loadedPage();
    rerender({ content: null });
    write(store);
    expect(termRequests(store)).toHaveLength(1);
    rerender();
    expect(termRequests(store)).toHaveLength(2);
  });

  it('requests again on the next tooltip route, not on the edit form', async () => {
    const { store, rerender } = await loadedPage();
    rerender({ pathname: '/de/page/edit' });
    write(store);
    expect(termRequests(store)).toHaveLength(1);
    rerender();
    expect(termRequests(store)).toHaveLength(2);
  });

  describe('new content whose navigation root is not expanded yet', () => {
    // The answer of a create request, which Volto keeps as the content
    // until its GET with the expanders has loaded the new page.
    const created = {
      '@id': 'http://localhost:8080/Plone/de/neu',
      '@components': {
        navroot: { '@id': 'http://localhost:8080/Plone/de/neu/@navroot' },
      },
    };
    const original = config.settings.apiExpanders;
    afterEach(() => {
      config.settings.apiExpanders = original;
    });

    it('waits for the expanded content, then requests once', async () => {
      config.settings.apiExpanders = [
        { match: '', GET_CONTENT: ['breadcrumbs', 'navroot'] },
      ];
      const { store, rerender } = await loadedPage();
      rerender({ pathname: '/de/add' });
      write(store);
      rerender({ pathname: '/de/neu', content: created });
      expect(termRequests(store)).toHaveLength(1);
      rerender({ pathname: '/de/neu' });
      expect(termRequests(store).map((r) => r.navroot)).toEqual(['/de', '/de']);
    });

    it('uses the site root when the project does not request the navigation root', async () => {
      config.settings.apiExpanders = [
        { match: '', GET_CONTENT: ['breadcrumbs'] },
      ];
      const { store, rerender } = await loadedPage();
      rerender({ pathname: '/de/neu', content: created });
      expect(termRequests(store).map((r) => r.navroot)).toEqual(['/de', '']);
    });
  });
});

// Terms belong to the session they were requested in: terms requested in a
// logged-in session are shown to no other session.
describe('GlossaryTermsLoader and the session', () => {
  interface State {
    router: { location: { pathname: string } };
    content: { data: unknown };
    intl: { locale: string };
    userSession: { token: string | null };
    glossaryTooltipTerms: TooltipTermsState;
  }
  const admin = jwt({ sub: 'admin', exp: 1796072915, fullname: null });
  const editor = jwt({ sub: 'editor', exp: 1796072915 });
  const reducer = (
    state: State | undefined,
    action: { type: string; token?: string | null },
  ) => ({
    router: { location: { pathname: '/de/page' } },
    content: { data: content('/de') },
    intl: { locale: 'de' },
    // Stands in for Volto's userSession reducer.
    userSession: {
      token:
        action.type === 'TOKEN'
          ? action.token ?? null
          : state?.userSession.token ?? null,
    },
    glossaryTooltipTerms: glossaryTooltipTerms(
      state?.glossaryTooltipTerms,
      action,
    ),
  });
  const klima = { term: 'Klima', definition: ['<p>öffentlich</p>'] };
  const wetter = { term: 'Wetter', definition: ['<p>privat</p>'] };

  type Store = ReturnType<typeof makeStore<State>>;
  const termRequests = (store: Store) =>
    store.requests.filter((r) => r.type === GET_GLOSSARY_TOOLTIP_TERMS);
  const indexOf = (store: Store, request: object) =>
    store.requests.indexOf(request as never);

  function page(store: Store) {
    return (
      <Provider store={store as never}>
        <GlossaryTermsLoader pathname="/de/page" content={content('/de')} />
        <main>
          <p>
            <GlossaryText text="Das Klima und das Wetter" />
          </p>
        </main>
      </Provider>
    );
  }

  /** A page whose terms were requested with `token` and answered with `items`. */
  function loadedPage(token: string | null, items: object[]) {
    const store = makeStore(reducer);
    store.dispatch({ type: 'TOKEN', token });
    render(page(store));
    act(() => {
      store.answer(0, { result: { items } });
    });
    return store;
  }

  function setToken(store: Store, token: string | null) {
    act(() => {
      store.dispatch({ type: 'TOKEN', token });
    });
  }

  function answerLatest(store: Store, items: object[]) {
    act(() => {
      store.answer(indexOf(store, termRequests(store).at(-1)!), {
        result: { items },
      });
    });
  }

  beforeEach(() => {
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: GlossaryTrigger as ComponentType,
    });
  });

  it('hides the terms of a logged-in user at once after the logout and requests again', async () => {
    const store = loadedPage(admin, [klima, wetter]);
    expect(await screen.findByRole('button', { name: 'Wetter' })).toBeTruthy();
    setToken(store, null);
    // Without waiting for any answer.
    expect(screen.queryByRole('button')).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1].session).toBeUndefined();
    answerLatest(store, [klima]);
    expect(await screen.findByRole('button', { name: 'Klima' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Wetter' })).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
  });

  it('does not accept an answer requested while logged in that arrives after the logout', async () => {
    const store = loadedPage(admin, [klima]);
    write(store);
    const reload = termRequests(store).at(-1)!;
    expect(reload).toMatchObject({ session: 'admin' });
    setToken(store, null);
    act(() => {
      store.answer(indexOf(store, reload), { result: { items: [wetter] } });
    });
    expect(screen.queryByRole('button', { name: 'Wetter' })).toBeNull();
    expect(store.getState().glossaryTooltipTerms.loading).toBe(true);
  });

  it('keeps the terms of a reader who was not logged in after the login and requests again', async () => {
    const store = loadedPage(null, [klima]);
    const trigger = await screen.findByRole('button', { name: 'Klima' });
    setToken(store, admin);
    expect(screen.getByRole('button', { name: 'Klima' })).toBe(trigger);
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1]).toMatchObject({ session: 'admin' });
    answerLatest(store, [klima, wetter]);
    expect(await screen.findByRole('button', { name: 'Wetter' })).toBeTruthy();
  });

  it('requests past caches while logged in, and not without a login', async () => {
    const store = loadedPage(null, [klima]);
    await screen.findByRole('button', { name: 'Klima' });
    setToken(store, admin);
    answerLatest(store, [klima, wetter]);
    setToken(store, null);
    expect(
      termRequests(store).map(
        (request) => (request as { request: { path: string } }).request.path,
      ),
    ).toEqual([
      '/de/@tooltip_terms',
      expect.stringMatching(/^\/de\/@tooltip_terms\?glossary-uncached=[^&]+$/),
      '/de/@tooltip_terms',
    ]);
  });

  it('hides the terms of one user from another user at once', async () => {
    const store = loadedPage(admin, [klima, wetter]);
    await screen.findByRole('button', { name: 'Wetter' });
    setToken(store, editor);
    expect(screen.queryByRole('button')).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1]).toMatchObject({ session: 'editor' });
  });

  it('keeps the terms of a logged-in user hidden while the reload after the logout runs and when it fails', async () => {
    const store = loadedPage(admin, [klima, wetter]);
    await screen.findByRole('button', { name: 'Wetter' });
    // Matched occurrences, active or not, have a wrapper.
    const wrappersOf = (text: string) =>
      [...document.querySelectorAll('.glossary-term')].filter(
        (wrapper) => wrapper.textContent === text,
      );
    /** Lets the frame pass in which occurrences become active. */
    const afterActivation = () =>
      act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    setToken(store, null);
    await afterActivation();
    expect(wrappersOf('Wetter')).toHaveLength(0);
    act(() => {
      store.answer(indexOf(store, termRequests(store).at(-1)!), {
        error: new Error('502'),
      });
    });
    await afterActivation();
    expect(wrappersOf('Wetter')).toHaveLength(0);
  });

  // A login or a logout in another tab of the same browser changes the
  // cookie auth_token, whose token Volto's API client sends, and not the
  // store of this tab.
  function setCookie(token: string | null) {
    document.cookie = token
      ? `auth_token=${token}; path=/`
      : 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  }
  /** Any change of the store, as a navigation makes one. */
  function storeChanges(store: Store) {
    act(() => {
      store.dispatch({ type: 'NAVIGATION' });
    });
  }

  it('follows a login and a logout in another tab from the next change of the store', async () => {
    onTestFinished(() => setCookie(null));
    const store = loadedPage(null, [klima]);
    await screen.findByRole('button', { name: 'Klima' });
    setCookie(editor);
    storeChanges(store);
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1]).toMatchObject({ session: 'editor' });
    answerLatest(store, [klima, wetter]);
    expect(await screen.findByRole('button', { name: 'Wetter' })).toBeTruthy();
    setCookie(null);
    storeChanges(store);
    // Without waiting for any answer.
    expect(screen.queryByRole('button', { name: 'Wetter' })).toBeNull();
    expect(termRequests(store)).toHaveLength(3);
    expect(termRequests(store)[2].session).toBeUndefined();
  });

  it("hides the terms of the store's user when the cookie belongs to another user", async () => {
    onTestFinished(() => setCookie(null));
    const store = loadedPage(admin, [klima, wetter]);
    await screen.findByRole('button', { name: 'Wetter' });
    setCookie(editor);
    storeChanges(store);
    expect(screen.queryByRole('button')).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1]).toMatchObject({ session: 'editor' });
  });

  it('changes nothing and requests nothing when the token of the same user is renewed', async () => {
    const store = loadedPage(admin, [klima, wetter]);
    const trigger = await screen.findByRole('button', { name: 'Wetter' });
    setToken(store, jwt({ sub: 'admin', exp: 1796072917, fullname: '' }));
    expect(screen.getByRole('button', { name: 'Wetter' })).toBe(trigger);
    expect(termRequests(store)).toHaveLength(1);
  });

  function write(store: Store) {
    const action = contentWrites[0][1]();
    act(() => {
      store.dispatch(action);
    });
    act(() => {
      store.answer(indexOf(store, action), { result: {} });
    });
  }
});
