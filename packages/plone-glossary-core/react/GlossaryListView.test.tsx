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
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { renderToString } from 'react-dom/server';
import {
  GlossaryListView,
  type GlossaryListViewProps,
  type GlossaryViewStrings,
} from './GlossaryListView';
import { expectNoA11yViolations } from './test-utils';

let consoleError: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

const PAGE = '/en/glossary';
const BACKEND = 'http://localhost:8080/Plone';

/** The adapter's English strings. */
const STRINGS: GlossaryViewStrings = {
  alphabetNavigation: 'Glossary index',
  termsLoading: 'Loading the glossary terms…',
  termsNotLoaded: 'The glossary terms could not be loaded.',
  termsLoaded: 'The glossary terms have been loaded.',
  noTerms: 'This glossary has no terms yet.',
  tryAgain: 'Try again',
};

/** Turns a URL of the backend into one of the app, as a frontend does. */
const toAppURL = (url: string) =>
  url.startsWith(BACKEND) ? url.slice(BACKEND.length) : url;
/** Turns the backend's URLs in HTML into the app's, as a frontend does. */
const toAppHTML = (html: string) => html.replaceAll(BACKEND, '');

/** An entry as the groups hold it, with the definitions that were filtered. */
const klima = {
  '@id': `${BACKEND}/en/glossary/klima`,
  id: 'klima',
  title: 'Klima',
  terms: ['Climate', 'Klimata'],
  description: '',
  definitions: ['<p>Wetter <strong>über</strong> Jahre</p>'],
};

type NavigationType = GlossaryListViewProps['navigationType'];
type ViewProps = Omit<GlossaryListViewProps, 'hash' | 'navigationType'>;
type ViewState = Partial<Omit<ViewProps, 'onRetry'>>;

/** The props of a glossary whose terms have loaded with `groups`. */
const loaded = (groups: Record<string, unknown>): ViewState => ({
  groups,
  shown: true,
  loaded: true,
  loading: false,
  failed: false,
});
/** The props after a failed request. */
const FAILED: ViewState = {
  groups: {},
  shown: true,
  loaded: true,
  loading: false,
  failed: true,
};
/** The props while a request loads. */
const LOADING: ViewState = {
  groups: {},
  shown: true,
  loaded: false,
  loading: true,
  failed: false,
};

/** Pushes a location to the test router. */
const PushContext = createContext<(to: string) => void>(() => undefined);

/**
 * A link of the test router: a click pushes its location, as the `Link` of
 * react-router does.
 */
function TestLink({ to, children }: { to: string; children: ReactNode }) {
  const push = useContext(PushContext);
  return (
    <a
      href={to}
      onClick={(event) => {
        event.preventDefault();
        push(to);
      }}
    >
      {children}
    </a>
  );
}

const DEFAULTS: Omit<ViewProps, 'onRetry'> = {
  groups: {},
  shown: true,
  loaded: false,
  loading: false,
  failed: false,
  showAlphabetNavigation: true,
  strings: STRINGS,
  Link: TestLink,
  toAppURL,
  toAppHTML,
};

/** A location of the test router, parsed from a path with a hash. */
function locationOf(to: string, navigationType: NavigationType) {
  const [pathname = '', fragment] = to.split('#');
  return {
    pathname,
    hash: fragment === undefined ? '' : `#${fragment}`,
    navigationType,
  };
}

interface SetupOptions {
  /** The router's first location; the view is shown on `PAGE` only. */
  path?: string;
  /** Rendered before the view, inside the router, as a page's header. */
  header?: ReactNode;
  /** The props that a retry sets, as a store does when the request starts. */
  retry?: ViewState;
  container?: HTMLElement;
}

/**
 * The view under a test router, which holds the hash and the navigation
 * type in state, as the location and the history's action of a router. The
 * router starts with `POP`, as at a page load, and a `TestLink` pushes.
 * `update` changes the view's props, as new state of a store does.
 */
function setup(state: ViewState = {}, options: SetupOptions = {}) {
  const { path = PAGE, header = null, retry, container } = options;
  const onRetry = vi.fn();
  let setView: (next: ViewState) => void = () => undefined;
  function Page() {
    const [view, set] = useState(state);
    const [location, setLocation] = useState(() => locationOf(path, 'POP'));
    setView = (next) => set((current) => ({ ...current, ...next }));
    const push = useCallback(
      (to: string) => setLocation(locationOf(to, 'PUSH')),
      [],
    );
    return (
      <PushContext.Provider value={push}>
        {header}
        {location.pathname === PAGE && (
          <GlossaryListView
            {...DEFAULTS}
            {...view}
            onRetry={() => {
              onRetry();
              if (retry) setView(retry);
            }}
            hash={location.hash}
            navigationType={location.navigationType}
          />
        )}
      </PushContext.Provider>
    );
  }
  const view = render(<Page />, container ? { container } : {});
  return { ...view, onRetry, update: (next: ViewState) => setView(next) };
}

// Every test starts without a hash; replaceState fires no hashchange.
beforeEach(() => {
  window.history.replaceState(null, '', PAGE);
  consoleError = vi.spyOn(console, 'error');
  consoleWarn = vi.spyOn(console, 'warn');
});

afterEach(() => {
  cleanup();
  // React reports missing act() and other mistakes on the console.
  expect(consoleError).not.toHaveBeenCalled();
  expect(consoleWarn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

/** Resolves once the window has seen the next hashchange. */
function nextHashChange() {
  return new Promise<void>((resolve) =>
    window.addEventListener('hashchange', () => resolve(), { once: true }),
  );
}

describe('GlossaryListView', () => {
  it('renders the term list on the server', () => {
    const html = renderToString(
      <GlossaryListView
        {...DEFAULTS}
        {...loaded({ K: [klima] })}
        onRetry={() => undefined}
        hash=""
        navigationType="POP"
      />,
    );
    expect(consoleError).not.toHaveBeenCalled();
    expect(html).toContain('Klima');
    expect(html).toContain('id="glossary-letter-K"');
  });

  it('renders the navigation and the list as siblings, without a wrapper', () => {
    const { container } = setup(loaded({ K: [klima] }));
    expect(
      [...container.children].map((child) => child.tagName.toLowerCase()),
    ).toEqual(['nav', 'section']);
    expect(container.querySelector('section')).toHaveAttribute(
      'id',
      'content-core',
    );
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

  it('links each title with Link to toAppURL of its @id', () => {
    const appURL = vi.fn((url: string) => `/app/${url.split('/').at(-1)}`);
    const Link = vi.fn(
      ({ to, children }: { to: string; children: ReactNode }) => (
        <a href={to} data-router-link="">
          {children}
        </a>
      ),
    );
    setup({ ...loaded({ K: [klima] }), toAppURL: appURL, Link });
    expect(appURL).toHaveBeenCalledWith(klima['@id']);
    expect(Link).toHaveBeenCalled();
    expect(Link.mock.calls.map(([props]) => props.to)).toEqual(
      Link.mock.calls.map(() => '/app/klima'),
    );
    const link = screen.getByRole('link', { name: 'Klima' });
    expect(link).toHaveAttribute('href', '/app/klima');
    expect(link).toHaveAttribute('data-router-link');
  });

  it('passes each definition through toAppHTML', () => {
    const appHTML = vi.fn((html: string) => `<p>App</p>${html}`);
    const { container } = setup({
      ...loaded({
        K: [
          klima,
          {
            ...klima,
            '@id': `${BACKEND}/en/glossary/kaelte`,
            title: 'Kälte',
            definitions: ['<p>a</p>', '<p>b</p>'],
          },
          {
            ...klima,
            '@id': `${BACKEND}/en/glossary/kies`,
            title: 'Kies',
            definitions: [],
          },
        ],
      }),
      toAppHTML: appHTML,
    });
    expect(new Set(appHTML.mock.calls.map(([html]) => html))).toEqual(
      new Set([klima.definitions[0], '<p>a</p>', '<p>b</p>', '']),
    );
    const definitions = [
      ...container.querySelectorAll('article.term .definition'),
    ].map((definition) => definition.innerHTML);
    expect(definitions).toEqual([
      `<p>App</p>${klima.definitions[0]}`,
      '<ol><li><p>App</p><p>a</p></li><li><p>App</p><p>b</p></li></ol>',
      '<p>App</p>',
    ]);
  });

  it('uses the headings h2 per letter and h3 per term', () => {
    setup(loaded({ K: [klima] }));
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
    window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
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
      window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
      setup(loaded({ K: [klima] }), { container });
      expect(Reflect.get(Document.prototype, 'activeElement', document)).toBe(
        document.getElementById('glossary-letter-K'),
      );
    },
  );

  it('focuses the letter heading of a hash when shown turns true in the render in which the terms arrive', () => {
    window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
    const { update } = setup({ shown: false });
    expect(document.getElementById('glossary-letter-K')).toBeNull();
    act(() => update(loaded({ K: [klima] })));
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
    window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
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

  it('leaves the focus where the reader already is when the terms arrive', () => {
    const search = document.createElement('input');
    search.setAttribute('aria-label', 'Search');
    document.body.append(search);
    onTestFinished(() => search.remove());
    window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
    const { update } = setup({ shown: false });
    act(() => search.focus());
    act(() => update(loaded({ K: [klima] })));
    expect(document.getElementById('glossary-letter-K')).toBeTruthy();
    expect(document.activeElement).toBe(search);
  });

  it('leaves the focus alone for a modified click on the current letter', async () => {
    window.history.replaceState(null, '', `${PAGE}#glossary-letter-K`);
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
    // Elements of the view that are not letter headings (both of them
    // focusable), a letter without entries, and a hash that does not decode.
    for (const hash of [
      '#content-core',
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

  it('moves the focus to the letter of the hash after an in-app link', async () => {
    setup(loaded({ K: [klima] }), {
      path: '/en/news',
      header: (
        <header>
          <TestLink to={`${PAGE}#glossary-letter-K`}>Terms with K</TestLink>
        </header>
      ),
    });
    // The link stays mounted in the header; the router fires no hashchange.
    await userEvent.click(screen.getByRole('link', { name: 'Terms with K' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-K'),
      ),
    );
  });

  it('moves the focus to the letter of an in-app link while the view is shown', async () => {
    // The router starts with a pop; the push of the link changes the hash
    // and the navigation type in one render.
    setup(loaded({ K: [klima], R: [{ ...klima, '@id': '/en/glossary/r' }] }), {
      header: (
        <header>
          <TestLink to={`${PAGE}#glossary-letter-R`}>Terms with R</TestLink>
        </header>
      ),
    });
    const link = screen.getByRole('link', { name: 'Terms with R' });
    await userEvent.click(link);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-R'),
      ),
    );
  });

  it('does not follow the hash again when only the navigation type changes', async () => {
    // The router's hash names K from the start, the window's names nothing.
    setup(loaded({ K: [klima] }), {
      path: `${PAGE}#glossary-letter-K`,
      header: (
        <header>
          <TestLink to={`${PAGE}#glossary-letter-K`}>Terms with K</TestLink>
        </header>
      ),
    });
    const link = screen.getByRole('link', { name: 'Terms with K' });
    // A push of the same location: the navigation type changes, the hash
    // does not, and the link keeps the focus.
    await userEvent.click(link);
    expect(document.activeElement).toBe(link);
    expect(document.getElementById('glossary-letter-K')).toBeTruthy();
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

  it('hides the alphabet navigation when showAlphabetNavigation is false', () => {
    setup({ ...loaded({ K: [klima] }), showAlphabetNavigation: false });
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('copes with entries without variants or definition', () => {
    const { container } = setup(
      loaded({
        K: [{ ...klima, terms: undefined, definitions: [] }],
      }),
    );
    expect(container.querySelector('.variants')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = setup(loaded({ K: [klima] }));
    await expectNoA11yViolations(container);
  });

  it('says that the terms could not be loaded and lets the reader try again', async () => {
    const { onRetry, container } = setup(FAILED);
    const message = screen.getByText('The glossary terms could not be loaded.');
    expect(container.querySelector('#content-core')).toContainElement(message);
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('does not call onRetry while the terms are loading', async () => {
    const { onRetry } = setup({ ...FAILED, loading: true });
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button);
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onRetry).not.toHaveBeenCalled();
  });

  describe('retry with props that change as a store does', () => {
    /** A glossary page whose first load failed; a retry starts loading. */
    function failedPage() {
      const page = setup(FAILED, { retry: LOADING });
      return {
        ...page,
        button: screen.getByRole('button', { name: 'Try again' }),
      };
    }
    const status = () => document.querySelector('[role="status"]')!;

    it('keeps the focus on "Try again" while the retry loads, then moves it to the first letter', async () => {
      const { onRetry, update, button } = failedPage();
      await userEvent.click(button);
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(button);
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(status()).toHaveTextContent('Loading the glossary terms…');
      // A second press while it loads requests nothing.
      await userEvent.click(button);
      expect(onRetry).toHaveBeenCalledTimes(1);
      await act(async () => {
        update(loaded({ K: [klima] }));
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
      const { update, button } = failedPage();
      await userEvent.click(button);
      await act(async () => {
        update(FAILED);
      });
      expect(document.activeElement).toBe(button);
      expect(button).not.toHaveAttribute('aria-disabled');
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      );
    });

    it('moves the focus to the list when a retry finds no terms', async () => {
      const { update, button } = failedPage();
      await userEvent.click(button);
      await act(async () => {
        update(loaded({}));
      });
      expect(document.activeElement).toBe(
        document.querySelector('#content-core'),
      );
      expect(status()).toHaveTextContent('This glossary has no terms yet.');
    });

    it('offers "Try again" when the reload fails', async () => {
      const wetter = {
        ...klima,
        '@id': `${BACKEND}/en/glossary/wetter`,
        id: 'wetter',
        title: 'Wetter',
        terms: [],
      };
      // The terms were shown; a reload after a write fails.
      const { onRetry, update } = setup(loaded({ K: [klima] }), {
        retry: LOADING,
      });
      act(() => update(LOADING));
      act(() => update(FAILED));
      expect(document.querySelector('[role="status"]')).toHaveTextContent(
        'The glossary terms could not be loaded.',
      );
      // A failed reload is not repeated by itself.
      expect(onRetry).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
      await act(async () => {
        update(loaded({ W: [wetter] }));
      });
      expect(screen.getByRole('link', { name: 'Wetter' })).toBeTruthy();
    });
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
    const { container } = setup(LOADING);
    expect(screen.queryByText('This glossary has no terms yet.')).toBeNull();
    expect(
      screen.queryByText('The glossary terms could not be loaded.'),
    ).toBeNull();
    // Only a retry announces the loading.
    expect(container.querySelector('[role="status"]')!.innerHTML).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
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
    setup(
      loaded({
        K: [
          {
            ...klima,
            definitions: [`<p><a href="${BACKEND}/en/weather">Weather</a></p>`],
          },
        ],
      }),
    );
    expect(
      screen.getByRole('link', { name: 'Weather' }).getAttribute('href'),
    ).toBe('/en/weather');
  });
});

// The view inserts as HTML only definitions that the backend's output
// filter passed, never `definition` of @glossary_terms.
describe('GlossaryListView inserts only filtered definitions', () => {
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
