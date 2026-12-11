import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { Provider } from 'react-redux';
import { Link, MemoryRouter, Route } from 'react-router-dom';
import configureStore from 'redux-mock-store';
import config from '@plone/volto/registry';
import { StrictMode } from 'react';
import { expectNoA11yViolations } from '@bluedynamics/plone-glossary-core/react/test-utils';
import { getGlossaryTerms } from '../actions';
import { glossaryTerms } from '../reducers';
import {
  contentWrites,
  IntlProvider,
  jwt,
  makeStore,
  makeVoltoStore,
  voltoReducer,
} from '../test-utils';
import GlossaryView from './GlossaryView';

const mockStore = configureStore();

/** An entry as the store holds it, with the definitions that were filtered. */
const klima = {
  '@id': 'http://localhost:3000/en/glossary/klima',
  id: 'klima',
  title: 'Klima',
  terms: ['Climate', 'Klimata'],
  description: '',
  definitions: ['<p>Wetter <strong>über</strong> Jahre</p>'],
};

/**
 * The outcome of one load: `@glossary_terms` answers `items`, and
 * `@tooltip_terms` of the glossary answers `definitions`.
 */
const answer = (items: object, definitions: object[] = []) => ({
  result: [{ items }, { items: definitions }],
});

const stateWith = (glossaryTerms: object | undefined) => ({ glossaryTerms });
const loaded = (items: object, path = '/en/glossary') =>
  stateWith({ path, items, loading: false, loaded: true, error: null });

const defaultContent: { '@id'?: string; title: string; description: string } = {
  title: 'Glossary',
  description: 'All terms',
};

function ui(
  state: object,
  store = mockStore(state),
  content = defaultContent,
  pathname = '/en/glossary',
) {
  return (
    <Provider store={store}>
      <IntlProvider locale="en" messages={{}}>
        <MemoryRouter>
          <GlossaryView content={content} location={{ pathname }} />
        </MemoryRouter>
      </IntlProvider>
    </Provider>
  );
}

function setup(state: object) {
  const store = mockStore(state);
  return { store, ...render(ui(state, store)) };
}

// Every test starts without a hash; replaceState fires no hashchange.
beforeEach(() => window.history.replaceState(null, '', '/en/glossary'));

afterEach(() => {
  cleanup();
  delete config.settings.glossary;
});

/** Resolves once the window has seen the next hashchange. */
function nextHashChange() {
  return new Promise<void>((resolve) =>
    window.addEventListener('hashchange', () => resolve(), { once: true }),
  );
}

describe('GlossaryView', () => {
  it('renders the term list on the server', () => {
    // react-redux warns about useLayoutEffect because jsdom provides a window.
    const messages: string[] = [];
    const error = vi.spyOn(console, 'error').mockImplementation((...args) => {
      messages.push(String(args[0]));
    });
    let html: string;
    try {
      html = renderToString(ui(loaded({ K: [klima] })));
    } finally {
      error.mockRestore();
    }
    expect(messages.filter((m) => !m.includes('useLayoutEffect'))).toEqual([]);
    expect(html).toContain('Klima');
    expect(html).toContain('id="glossary-letter-K"');
  });

  it('does not load again when the terms for this path are in the store', () => {
    const { store } = setup(loaded({ K: [klima] }));
    expect(store.getActions()).toEqual([]);
  });

  it('does not load again while the terms for this path are loading', () => {
    const { store } = setup(
      stateWith({
        path: '/en/glossary',
        items: {},
        loading: true,
        loaded: false,
        error: null,
      }),
    );
    expect(store.getActions()).toEqual([]);
  });

  it('loads the terms when they are missing', () => {
    const { store } = setup(stateWith(undefined));
    expect(store.getActions()).toEqual([getGlossaryTerms('/en/glossary')]);
  });

  it('loads the terms when they belong to another path, and shows none of them', () => {
    const { store } = setup(loaded({ K: [klima] }, '/de/glossar'));
    expect(store.getActions()).toEqual([getGlossaryTerms('/en/glossary')]);
    expect(screen.queryByText('Klima')).toBeNull();
  });

  it('shows variants and the definition of each entry', () => {
    const { container } = setup(loaded({ K: [klima] }));
    expect(
      screen.getByRole('link', { name: 'Klima' }).getAttribute('href'),
    ).toBe('/en/glossary/klima');
    expect(container.querySelector('.variants')!.textContent).toContain(
      'Climate, Klimata',
    );
    const definition = container.querySelector('article.term div.definition')!;
    expect(definition.innerHTML).toBe(
      '<p>Wetter <strong>über</strong> Jahre</p>',
    );
    expect(container.querySelector('p > p')).toBeNull();
  });

  it('uses the headings h1, h2 per letter and h3 per term', () => {
    setup(loaded({ K: [klima] }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Glossary',
    );
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('K');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toContain(
      'Klima',
    );
  });

  it('labels the alphabet navigation', () => {
    setup(loaded({ K: [klima] }));
    expect(
      screen.getByRole('navigation', { name: 'Glossary index' }),
    ).toBeTruthy();
  });

  it('links only letters that have entries', () => {
    setup(loaded({ K: [klima] }));
    const nav = screen.getByRole('navigation', { name: 'Glossary index' });
    const k = screen.getByRole('link', { name: 'K' });
    expect(nav.contains(k)).toBe(true);
    expect(k.getAttribute('href')).toBe('#glossary-letter-K');
    expect(screen.queryByRole('link', { name: 'A' })).toBeNull();
    const a = nav.querySelector('span.unmatched')!;
    expect(a.textContent).toBe('A');
    expect(nav.querySelectorAll('a')).toHaveLength(1);
  });

  it('moves focus to the letter heading when a letter is activated', async () => {
    setup(loaded({ K: [klima] }));
    const heading = document.getElementById('glossary-letter-K')!;
    expect(heading.getAttribute('tabindex')).toBe('-1');
    await userEvent.click(screen.getByRole('link', { name: 'K' }));
    // jsdom follows the link and fires hashchange in two later tasks.
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('keeps the letter link native: the default action is not prevented', async () => {
    setup(loaded({ K: [klima] }));
    const notPrevented = fireEvent.click(
      screen.getByRole('link', { name: 'K' }),
    );
    expect(notPrevented).toBe(true);
    // jsdom follows the link in a task after the click, like Firefox, and the
    // focus follows the fragment navigation.
    await waitFor(() =>
      expect(window.location.hash).toBe('#glossary-letter-K'),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-K'),
      ),
    );
  });

  it('focuses the letter heading when the hash changes to it', async () => {
    setup(loaded({ K: [klima], R: [{ ...klima, '@id': '/en/glossary/r' }] }));
    const changed = nextHashChange();
    window.location.hash = '#glossary-letter-R';
    await changed;
    expect(document.activeElement).toBe(
      document.getElementById('glossary-letter-R'),
    );
    // Back to an earlier letter, as with the browser's Back button.
    const back = nextHashChange();
    window.location.hash = '#glossary-letter-K';
    await back;
    expect(document.activeElement).toBe(
      document.getElementById('glossary-letter-K'),
    );
  });

  it('focuses the letter heading on a page loaded with its hash', () => {
    window.history.replaceState(null, '', '/en/glossary#glossary-letter-K');
    setup(loaded({ K: [klima] }));
    expect(document.activeElement).toBe(
      document.getElementById('glossary-letter-K'),
    );
  });

  // In a browser, an image named `body` or `activeElement` in a definition
  // replaces that property of the document. jsdom has no such names, an own
  // property of the document stands in for the image.
  it.each(['body', 'activeElement'])(
    'focuses the letter heading of the hash when a definition shadows document.%s',
    (name) => {
      const container = document.createElement('div');
      const image = document.createElement('img');
      document.body.append(container, image);
      Object.defineProperty(document, name, {
        value: image,
        configurable: true,
      });
      onTestFinished(() => {
        Reflect.deleteProperty(document, name);
        container.remove();
        image.remove();
      });
      window.history.replaceState(null, '', '/en/glossary#glossary-letter-K');
      const state = loaded({ K: [klima] });
      render(ui(state, mockStore(state)), { container });
      expect(Reflect.get(Document.prototype, 'activeElement', document)).toBe(
        document.getElementById('glossary-letter-K'),
      );
    },
  );

  it('focuses the letter heading of a hash once the terms have loaded', () => {
    window.history.replaceState(null, '', '/en/glossary#glossary-letter-K');
    const store = mockStore(stateWith(undefined));
    const view = render(ui(stateWith(undefined), store));
    expect(document.getElementById('glossary-letter-K')).toBeNull();
    const state = loaded({ K: [klima] });
    view.rerender(ui(state, mockStore(state)));
    expect(document.activeElement).toBe(
      document.getElementById('glossary-letter-K'),
    );
  });

  it('leaves the focus where the reader already is when the view mounts with a hash', async () => {
    const search = document.createElement('input');
    search.setAttribute('aria-label', 'Search');
    document.body.append(search);
    onTestFinished(() => search.remove());
    act(() => search.focus());
    window.history.replaceState(null, '', '/en/glossary#glossary-letter-K');
    setup(loaded({ K: [klima], R: [{ ...klima, '@id': '/en/glossary/r' }] }));
    expect(document.activeElement).toBe(search);
    // The reader's own navigation still moves the focus.
    const changed = nextHashChange();
    window.location.hash = '#glossary-letter-R';
    await changed;
    expect(document.activeElement).toBe(
      document.getElementById('glossary-letter-R'),
    );
  });

  it('leaves the focus alone for a modified click on the current letter', async () => {
    window.history.replaceState(null, '', '/en/glossary#glossary-letter-K');
    setup(loaded({ K: [klima] }));
    const heading = document.getElementById('glossary-letter-K')!;
    const link = screen.getByRole('link', { name: 'K' });
    act(() => link.focus());
    // New tab, new window or download: this page stays as it is.
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      fireEvent.click(link, { [modifier]: true });
    }
    fireEvent.click(link, { button: 1 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).toBe(link);
    // Control: a plain click on the same letter moves it.
    fireEvent.click(link);
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('focuses the heading again when the same letter is clicked twice', async () => {
    setup(loaded({ K: [klima] }));
    const heading = document.getElementById('glossary-letter-K')!;
    const link = screen.getByRole('link', { name: 'K' });
    const changed = nextHashChange();
    fireEvent.click(link);
    await changed;
    expect(document.activeElement).toBe(heading);

    act(() => link.focus());
    const hashChange = vi.fn();
    window.addEventListener('hashchange', hashChange);
    onTestFinished(() => window.removeEventListener('hashchange', hashChange));
    expect(fireEvent.click(link)).toBe(true);
    // Like Firefox, the browser clears the focus while it follows the link,
    // after the click handlers ran.
    act(() => (document.activeElement as HTMLElement).blur());
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(window.location.hash).toBe('#glossary-letter-K');
    expect(hashChange).not.toHaveBeenCalled();
  });

  it('ignores a hash that names no letter', async () => {
    setup(
      loaded({
        K: [
          {
            ...klima,
            definitions: ['<p><a id="source" href="/quelle">Quelle</a></p>'],
          },
        ],
      }),
    );
    const link = screen.getByRole('link', { name: 'K' });
    act(() => link.focus());
    // Elements of the view that are not letter headings (one of them
    // focusable), a letter without entries, and a hash that does not decode.
    for (const hash of [
      '#content',
      '#source',
      '#glossary-letter-Q',
      '#%E0%A4%A',
    ]) {
      const changed = nextHashChange();
      window.location.hash = hash;
      await changed;
      expect(document.activeElement).toBe(link);
    }
  });

  it('copes with a letter link whose target is missing', async () => {
    setup(loaded({ K: [klima] }));
    document.getElementById('glossary-letter-K')!.removeAttribute('id');
    const changed = nextHashChange();
    expect(fireEvent.click(screen.getByRole('link', { name: 'K' }))).toBe(true);
    // jsdom follows the link in a later task; wait for it, so its hashchange
    // cannot reach the next test.
    await changed;
    expect(window.location.hash).toBe('#glossary-letter-K');
  });

  it('renders the sections in the order of the navigation', () => {
    const { container } = setup(
      loaded({
        K: [klima],
        '1': [{ ...klima, '@id': '/en/glossary/eins' }],
        A: [{ ...klima, '@id': '/en/glossary/a' }],
      }),
    );
    const ids = [...container.querySelectorAll('section h2')].map((h) => h.id);
    expect(ids).toEqual([
      'glossary-letter-A',
      'glossary-letter-K',
      'glossary-letter-1',
    ]);
    const nav = [...container.querySelectorAll('nav a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(nav).toEqual(ids.map((id) => `#${id}`));
  });

  it('leaves out groups and fields that are not usable', () => {
    const { container } = setup(
      loaded({
        A: 'broken',
        // `definition` of @glossary_terms is not read: it is unfiltered.
        K: [{ ...klima, terms: 'Climate', definition: 42, definitions: [] }],
      }),
    );
    expect(container.querySelector('h2#glossary-letter-A')).toBeNull();
    expect(screen.queryByRole('link', { name: 'A' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
    expect(container.querySelector('.variants')).toBeNull();
    expect(container.querySelector('.definition')!.innerHTML).toBe('');
  });

  it('keys the terms on the content, not on the location', () => {
    const content = {
      ...defaultContent,
      '@id': 'http://localhost:3000/en/glossary',
    };
    const state = loaded({ K: [klima] });
    const store = mockStore(state);
    const view = render(ui(state, store, content));
    view.rerender(ui(state, store, content, '/en/other-page'));
    expect(store.getActions()).toEqual([]);
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
  });

  it('adds group keys outside A to Z', () => {
    const { container } = setup(loaded({ '1': [{ ...klima, title: 'Eins' }] }));
    expect(container.querySelector('h2#glossary-letter-1')).toBeTruthy();
    expect(screen.getByRole('link', { name: '1' }).getAttribute('href')).toBe(
      '#glossary-letter-1',
    );
    expect(container.querySelectorAll('nav .unmatched, nav a')).toHaveLength(
      27,
    );
  });

  it('hides the alphabet navigation when showAlphabetNavigation is false, read at render', () => {
    config.settings.glossary = { showAlphabetNavigation: false };
    setup(loaded({ K: [klima] }));
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('renders the description and copes with entries without variants or definition', () => {
    const { container } = setup(
      loaded({
        K: [{ ...klima, terms: undefined, definitions: [] }],
      }),
    );
    expect(screen.getByText('All terms')).toBeTruthy();
    expect(container.querySelector('.variants')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = setup(loaded({ K: [klima] }));
    await expectNoA11yViolations(container);
  });

  it('says that the terms could not be loaded and lets the reader try again', async () => {
    const { store, container } = setup(
      stateWith({
        path: '/en/glossary',
        items: {},
        loading: false,
        loaded: true,
        error: new Error('502'),
      }),
    );
    const message = screen.getByText('The glossary terms could not be loaded.');
    expect(container.querySelector('#content-core')).toContainElement(message);
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(store.getActions()).toEqual([getGlossaryTerms('/en/glossary')]);
    await expectNoA11yViolations(container);
  });

  describe('retry with a store that behaves like Volto', () => {
    const reducer = (
      state: { glossaryTerms: ReturnType<typeof glossaryTerms> } | undefined,
      action: { type: string },
    ) => ({ glossaryTerms: glossaryTerms(state?.glossaryTerms, action) });

    /** A glossary page whose first load failed. */
    function failedPage() {
      const store = makeStore(reducer);
      store.dispatch(getGlossaryTerms('/en/glossary'));
      store.answer(0, { error: new Error('502') });
      render(ui({}, store as never));
      return {
        store,
        button: screen.getByRole('button', { name: 'Try again' }),
      };
    }
    const status = () => document.querySelector('[role="status"]')!;

    it('keeps the focus on "Try again" while the retry loads, then moves it to the first letter', async () => {
      const { store, button } = failedPage();
      await userEvent.click(button);
      expect(store.requests).toHaveLength(2);
      expect(document.activeElement).toBe(button);
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(status()).toHaveTextContent('Loading the glossary terms…');
      // A second press while it loads requests nothing.
      await userEvent.click(button);
      expect(store.requests).toHaveLength(2);
      await act(async () => {
        store.answer(1, answer({ K: [klima] }));
      });
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-K'),
      );
      expect(status()).toHaveTextContent(
        'The glossary terms have been loaded.',
      );
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('announces a repeated failure and keeps the focus on "Try again"', async () => {
      const { store, button } = failedPage();
      await userEvent.click(button);
      await act(async () => {
        store.answer(1, { error: new Error('502') });
      });
      expect(document.activeElement).toBe(button);
      expect(button).not.toHaveAttribute('aria-disabled');
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      );
    });

    it('moves the focus to the list when a retry finds no terms', async () => {
      const { store, button } = failedPage();
      await userEvent.click(button);
      await act(async () => {
        store.answer(1, answer({}));
      });
      expect(document.activeElement).toBe(
        document.querySelector('#content-core'),
      );
      expect(status()).toHaveTextContent('This glossary has no terms yet.');
    });
  });

  it('requests the terms once in StrictMode', () => {
    const store = makeStore(
      (
        state: { glossaryTerms: ReturnType<typeof glossaryTerms> } | undefined,
        action: { type: string },
      ) => ({ glossaryTerms: glossaryTerms(state?.glossaryTerms, action) }),
    );
    render(<StrictMode>{ui({}, store as never)}</StrictMode>);
    expect(store.requests).toHaveLength(1);
  });

  it('says that a glossary without terms has none', () => {
    const { container } = setup(loaded({}));
    expect(
      within(container.querySelector('#content-core')!).getByText(
        'This glossary has no terms yet.',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText('The glossary terms could not be loaded.'),
    ).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says nothing while the terms are loading', () => {
    setup(
      stateWith({
        path: '/en/glossary',
        items: {},
        loading: true,
        loaded: false,
        error: null,
      }),
    );
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
    expect(
      screen.queryByText('The glossary terms could not be loaded.'),
    ).toBeNull();
  });

  it('leaves out malformed entries without breaking the page', () => {
    const { container } = setup(
      loaded({
        K: [
          null,
          'Klima',
          { ...klima, title: { de: 'Klima' } },
          { ...klima, '@id': 42, title: 'Kohlenstoff', terms: [{ x: 1 }, 'C'] },
          { ...klima, '@id': '/en/glossary/kalt', title: 'Kalt', terms: [] },
        ],
      }),
    );
    const titles = [...container.querySelectorAll('article.term h3')].map(
      (heading) => heading.textContent,
    );
    expect(titles).toEqual(['Kohlenstoff C', 'Kalt']);
    // Without a usable @id the title is not a link.
    expect(screen.queryByRole('link', { name: 'Kohlenstoff' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Kalt' }).getAttribute('href'),
    ).toBe('/en/glossary/kalt');
  });

  it('turns backend URLs in definitions into app URLs', () => {
    const api = config.settings.apiPath;
    setup(
      loaded({
        K: [
          {
            ...klima,
            definitions: [`<p><a href="${api}/en/weather">Weather</a></p>`],
          },
        ],
      }),
    );
    expect(
      screen.getByRole('link', { name: 'Weather' }).getAttribute('href'),
    ).toBe('/en/weather');
  });

  it('moves the focus to the letter of the hash after an in-app link', async () => {
    const store = mockStore(loaded({ K: [klima] }));
    render(
      <Provider store={store}>
        <IntlProvider locale="en" messages={{}}>
          <MemoryRouter initialEntries={['/en/news']}>
            <header>
              <Link to="/en/glossary#glossary-letter-K">Terms with K</Link>
            </header>
            <Route
              path="/en/glossary"
              render={({ location }) => (
                <GlossaryView content={defaultContent} location={location} />
              )}
            />
          </MemoryRouter>
        </IntlProvider>
      </Provider>,
    );
    // The link stays mounted in the header; the router fires no hashchange.
    await userEvent.click(screen.getByRole('link', { name: 'Terms with K' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-K'),
      ),
    );
  });
});

describe('GlossaryView after a write in this browser', () => {
  const reducer = (
    state: { glossaryTerms: ReturnType<typeof glossaryTerms> } | undefined,
    action: { type: string },
  ) => ({ glossaryTerms: glossaryTerms(state?.glossaryTerms, action) });
  type Store = ReturnType<typeof makeStore<ReturnType<typeof reducer>>>;
  const wetter = {
    ...klima,
    '@id': 'http://localhost:3000/en/glossary/wetter',
    id: 'wetter',
    title: 'Wetter',
    terms: [],
  };
  const termRequests = (store: Store) =>
    store.requests.filter((r) => r.type === getGlossaryTerms('').type);
  const indexOf = (store: Store, request: object) =>
    store.requests.indexOf(request as never);

  /** A store whose terms of /en/glossary have loaded with `items`. */
  function loadedStore(items: object = { K: [klima] }) {
    const store = makeStore(reducer);
    store.dispatch(getGlossaryTerms('/en/glossary'));
    store.answer(0, answer(items));
    return store;
  }

  /** Dispatches a write as Volto does and answers it with `outcome`. */
  function write(
    store: Store,
    outcome: { result: unknown } | { error: unknown } = { result: {} },
  ) {
    const action = contentWrites[0][1]();
    act(() => {
      store.dispatch(action);
    });
    act(() => {
      store.answer(indexOf(store, action), outcome);
    });
  }

  async function answerTerms(
    store: Store,
    outcome: { result: unknown } | { error: unknown },
  ) {
    await act(async () => {
      store.answer(indexOf(store, termRequests(store).at(-1)!), outcome);
    });
  }

  it('lists a term that was added while the reader was elsewhere', async () => {
    const store = loadedStore();
    // The editor leaves the glossary, adds a term, and comes back.
    write(store);
    render(ui({}, store as never));
    expect(termRequests(store)).toEqual([
      getGlossaryTerms('/en/glossary'),
      getGlossaryTerms('/en/glossary'),
    ]);
    await answerTerms(store, answer({ K: [klima], W: [wetter] }));
    expect(screen.getByRole('link', { name: 'Wetter' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
  });

  it('loads again when a write succeeds while it is shown, not when it fails', async () => {
    const store = loadedStore();
    render(ui({}, store as never));
    expect(termRequests(store)).toHaveLength(1);
    write(store, { error: new Error('409') });
    expect(termRequests(store)).toHaveLength(1);
    write(store);
    expect(termRequests(store)).toHaveLength(2);
    await answerTerms(store, answer({ W: [wetter] }));
    expect(screen.getByRole('link', { name: 'Wetter' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Klima' })).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
  });

  it('offers "Try again" when the reload fails', async () => {
    const store = loadedStore();
    write(store);
    render(ui({}, store as never));
    await answerTerms(store, { error: new Error('502') });
    expect(document.querySelector('[role="status"]')).toHaveTextContent(
      'The glossary terms could not be loaded.',
    );
    // A failed reload is not repeated by itself.
    expect(termRequests(store)).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(termRequests(store)).toHaveLength(3);
    await answerTerms(store, answer({ W: [wetter] }));
    expect(screen.getByRole('link', { name: 'Wetter' })).toBeTruthy();
  });

  it('requests once after a write in StrictMode', () => {
    const store = loadedStore();
    write(store);
    render(<StrictMode>{ui({}, store as never)}</StrictMode>);
    expect(termRequests(store)).toHaveLength(2);
  });
});

// Terms belong to the session they were requested in: terms requested in a
// logged-in session are shown to no other session.
describe('GlossaryView and the session', () => {
  type State = {
    userSession: { token: string | null };
    glossaryTerms: ReturnType<typeof glossaryTerms>;
  };
  const reducer = (
    state: State | undefined,
    action: { type: string; token?: string | null },
  ): State => ({
    userSession: {
      token:
        action.type === 'TOKEN'
          ? action.token ?? null
          : state?.userSession.token ?? null,
    },
    glossaryTerms: glossaryTerms(state?.glossaryTerms, action),
  });
  type Store = ReturnType<typeof makeStore<State>>;
  const admin = jwt({ sub: 'admin', exp: 1796072915 });
  const termRequests = (store: Store) =>
    store.requests.filter((r) => r.type === getGlossaryTerms('').type);

  /** A glossary page whose terms were requested with `token`. */
  function loadedPage(token: string | null) {
    const store = makeStore(reducer);
    store.dispatch({ type: 'TOKEN', token });
    render(ui({}, store as never));
    act(() => {
      store.answer(0, answer({ K: [klima] }));
    });
    return store;
  }

  function setToken(store: Store, token: string | null) {
    act(() => {
      store.dispatch({ type: 'TOKEN', token });
    });
  }

  it('hides the terms of a logged-in user at once after the logout and loads them again', async () => {
    const store = loadedPage(admin);
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
    setToken(store, null);
    expect(screen.queryByRole('link', { name: 'Klima' })).toBeNull();
    // Not taken for an empty glossary.
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
    expect(termRequests(store)).toHaveLength(2);
    expect(termRequests(store)[1].session).toBeUndefined();
    await act(async () => {
      store.answer(
        store.requests.indexOf(termRequests(store)[1]),
        answer({ K: [klima] }),
      );
    });
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
  });

  it('requests nothing when the token of the same user is renewed', () => {
    const store = loadedPage(admin);
    setToken(store, jwt({ sub: 'admin', exp: 1796072917 }));
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
    expect(termRequests(store)).toHaveLength(1);
  });

  it('shows no terms of a logged-in user to another session, before any request', () => {
    // A store that changes nothing by itself: what the view renders comes
    // from this state alone.
    const store = mockStore({
      userSession: { token: null },
      glossaryTerms: {
        path: '/en/glossary',
        items: { K: [klima] },
        loading: false,
        loaded: true,
        error: null,
        session: 'admin',
      },
    });
    render(ui({}, store));
    expect(screen.queryByRole('link', { name: 'Klima' })).toBeNull();
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
  });

  it('requests the terms for the session of the reader', () => {
    const store = mockStore({ userSession: { token: admin } });
    render(ui({}, store));
    expect(store.getActions()).toEqual([
      expect.objectContaining({ path: '/en/glossary', session: 'admin' }),
    ]);
  });

  it('requests the terms for the user of the cookie auth_token, which another tab set', () => {
    document.cookie = `auth_token=${jwt({ sub: 'editor', exp: 1796072915 })}; path=/`;
    onTestFinished(() => {
      document.cookie =
        'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    });
    const store = mockStore({ userSession: { token: null } });
    render(ui({}, store));
    expect(store.getActions()).toEqual([
      expect.objectContaining({ path: '/en/glossary', session: 'editor' }),
    ]);
  });

  it('requests the terms of "Try again" for the current session', async () => {
    const store = makeStore(reducer);
    store.dispatch({ type: 'TOKEN', token: admin });
    render(ui({}, store as never));
    act(() => {
      store.answer(0, { error: new Error('502') });
    });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => {
      store.answer(
        store.requests.indexOf(termRequests(store).at(-1)!),
        answer({ K: [klima] }),
      );
    });
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
    setToken(store, null);
    expect(screen.queryByRole('link', { name: 'Klima' })).toBeNull();
  });
});

// The view inserts as HTML only definitions that the backend's output
// filter passed, never `definition` of @glossary_terms.
describe('GlossaryView inserts only filtered definitions', () => {
  const RAW = '<p>RAW-MARKER</p><img src="x" onerror="window.rawMarker = 1">';

  it('never inserts the definition of @glossary_terms', () => {
    const { container } = setup(
      loaded({ K: [{ ...klima, definition: RAW, definitions: [] }] }),
    );
    expect(container.textContent).not.toContain('RAW-MARKER');
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
  });

  it('shows the definition that the backend filtered', () => {
    const { container } = setup(
      loaded({
        K: [{ ...klima, definition: RAW, definitions: ['<p>Filtered</p>'] }],
      }),
    );
    expect(container.querySelector('article.term .definition')!.innerHTML).toBe(
      '<p>Filtered</p>',
    );
    expect(container.textContent).not.toContain('RAW-MARKER');
  });

  it('lists several definitions of one title as a list, and is accessible', async () => {
    const { container } = setup(
      loaded({
        K: [
          {
            ...klima,
            definition: RAW,
            definitions: ['<p>One</p>', '<p>Two</p>'],
          },
        ],
      }),
    );
    const items = container.querySelectorAll(
      'article.term .definition ol > li',
    );
    expect([...items].map((item) => item.innerHTML)).toEqual([
      '<p>One</p>',
      '<p>Two</p>',
    ]);
    expect(container.textContent).not.toContain('RAW-MARKER');
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    await expectNoA11yViolations(container);
  });

  it.each([
    ['without definitions', undefined],
    ['with definitions that are not a list', '<p>One</p>'],
  ])(
    'lists an entry %s without a definition',
    (_label, definitions: unknown) => {
      const { definitions: _known, ...withoutDefinitions } = klima;
      const entry =
        definitions === undefined
          ? withoutDefinitions
          : { ...withoutDefinitions, definitions };
      const { container } = setup(loaded({ K: [entry] }));
      expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
      expect(
        container.querySelector('article.term .definition')!.innerHTML,
      ).toBe('');
    },
  );

  it('leaves out definitions that are not strings', () => {
    const { container } = setup(
      loaded({ K: [{ ...klima, definitions: [42, '<p>One</p>', null] }] }),
    );
    expect(container.querySelector('article.term .definition')!.innerHTML).toBe(
      '<p>One</p>',
    );
  });

  it('lists a term without a filtered definition without one', () => {
    const { container } = setup(
      loaded({ K: [{ ...klima, definition: '<p>Raw</p>', definitions: [] }] }),
    );
    expect(screen.getByRole('link', { name: 'Klima' })).toBeTruthy();
    expect(container.querySelector('article.term .definition')!.innerHTML).toBe(
      '',
    );
  });
});

// One load of the view makes two requests through Volto's own API
// middleware: @glossary_terms for the list and @tooltip_terms of the same
// glossary for the filtered definitions.
describe('GlossaryView requests through Volto’s middleware', () => {
  const reducer = voltoReducer({ glossaryTerms });
  type Store = ReturnType<typeof makeVoltoStore<ReturnType<typeof reducer>>>;
  const TERMS = '/en/glossary/@glossary_terms';
  const DEFINITIONS = '/en/glossary/@tooltip_terms';
  const admin = jwt({ sub: 'admin', exp: 1796072915 });
  const terms = {
    items: {
      K: [
        {
          '@id': '/en/glossary/klima',
          id: 'klima',
          title: 'Klima',
          terms: [],
          definition: '<p>RAW-MARKER</p>',
          description: '',
        },
      ],
    },
  };
  const definitions = (text: string) => ({
    items: [{ term: 'Klima', definition: [`<p>${text}</p>`] }],
  });
  const count = (store: Store, path: string) =>
    store.addresses().filter((requested) => requested === path).length;
  /** Which requests carry the parameter that bypasses caches. */
  const bypassing = (store: Store) =>
    store.paths().map((path) => /[?&]glossary-uncached=/.test(path));

  function page(token: string | null = null) {
    const store = makeVoltoStore(reducer);
    store.dispatch({ type: 'TOKEN', token });
    render(ui({}, store as never));
    return store;
  }

  /** Answers the latest request of both paths. */
  async function answerBoth(store: Store, text = 'Filtered') {
    await act(async () => {
      store.answer(store.last(TERMS), { result: terms });
      store.answer(store.last(DEFINITIONS), { result: definitions(text) });
    });
  }

  const definitionText = () =>
    document.querySelector('article.term .definition')?.textContent;

  it('requests both once in the browser and shows only the filtered definition', async () => {
    const store = page();
    expect(store.paths()).toEqual([TERMS, DEFINITIONS]);
    await answerBoth(store);
    expect(definitionText()).toBe('Filtered');
    expect(document.body.textContent).not.toContain('RAW-MARKER');
    expect(store.paths()).toEqual([TERMS, DEFINITIONS]);
  });

  it('requests both once in StrictMode', () => {
    const store = makeVoltoStore(reducer);
    render(<StrictMode>{ui({}, store as never)}</StrictMode>);
    expect(store.paths()).toEqual([TERMS, DEFINITIONS]);
  });

  it('requests both again, once each, after a write', async () => {
    const store = page();
    await answerBoth(store, 'Before');
    const write = contentWrites[0][1]();
    act(() => {
      // Volto's middleware sends the write to the API; it succeeds.
      store.dispatch(write);
    });
    const writeIndex = store.paths().length - 1;
    await act(async () => {
      store.answer(writeIndex, { result: {} });
    });
    expect(count(store, TERMS)).toBe(2);
    expect(count(store, DEFINITIONS)).toBe(2);
    await answerBoth(store, 'After');
    expect(definitionText()).toBe('After');
    expect(count(store, TERMS)).toBe(2);
    expect(count(store, DEFINITIONS)).toBe(2);
  });

  it('requests both again, once each, after the session changes, and hides the definitions of the earlier one at once', async () => {
    const store = page(admin);
    await answerBoth(store, 'Admin');
    expect(definitionText()).toBe('Admin');
    act(() => {
      store.dispatch({ type: 'TOKEN', token: null });
    });
    expect(document.body.textContent).not.toContain('Admin');
    expect(count(store, TERMS)).toBe(2);
    expect(count(store, DEFINITIONS)).toBe(2);
    // The admin's requests bypass caches, the reader's do not.
    expect(bypassing(store)).toEqual([true, true, false, false]);
    await answerBoth(store, 'Reader');
    expect(definitionText()).toBe('Reader');
  });

  it.each([
    ['@glossary_terms', TERMS, DEFINITIONS],
    ['@tooltip_terms', DEFINITIONS, TERMS],
  ])(
    'shows the error state when only %s fails, and "Try again" requests both',
    async (name, failing, answered) => {
      const store = page();
      await act(async () => {
        store.answer(store.last(answered), {
          result: answered === TERMS ? terms : definitions('Filtered'),
        });
        store.answer(store.last(failing), { error: new Error('502') });
      });
      expect(document.querySelector('[role="status"]')).toHaveTextContent(
        'The glossary terms could not be loaded.',
      );
      expect(screen.queryByRole('link', { name: 'Klima' })).toBeNull();
      const button = screen.getByRole('button', { name: 'Try again' });
      await userEvent.click(button);
      expect(store.paths()).toEqual([TERMS, DEFINITIONS, TERMS, DEFINITIONS]);
      expect(document.activeElement).toBe(button);
      await answerBoth(store);
      expect(definitionText()).toBe('Filtered');
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-K'),
      );
    },
  );

  it('ignores a late answer of an earlier load to either request', async () => {
    const store = page(admin);
    // The first load is still open when the session changes.
    act(() => {
      store.dispatch({ type: 'TOKEN', token: null });
    });
    expect(store.addresses()).toEqual([TERMS, DEFINITIONS, TERMS, DEFINITIONS]);
    expect(bypassing(store)).toEqual([true, true, false, false]);
    await act(async () => {
      store.answer(0, { result: terms });
    });
    await answerBoth(store, 'Reader');
    expect(definitionText()).toBe('Reader');
    // The definitions of the first load arrive last.
    await act(async () => {
      store.answer(1, { result: definitions('Admin') });
    });
    expect(definitionText()).toBe('Reader');
    expect(document.body.textContent).not.toContain('Admin');
  });
});
