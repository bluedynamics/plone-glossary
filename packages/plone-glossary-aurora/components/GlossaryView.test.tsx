import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { StrictMode, useEffect, useLayoutEffect, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import {
  I18nextProvider,
  initReactI18next,
  useTranslation,
} from 'react-i18next';
import {
  createRoutesStub,
  Outlet,
  useNavigate,
  useRevalidator,
  useRouteLoaderData,
  type HydrationState,
  type NavigateFunction,
} from 'react-router';
import config from '@plone/registry';
import de from '../locales/de/common.json';
import en from '../locales/en/common.json';
import type { GlossaryViewData } from '../server/glossaryView.server';
import GlossaryView from './GlossaryView';
import { stubFetch, type TermsRequest } from './test-utils';

/** An entry of a glossary's groups, as the server joins them. */
const entry = (path: string, title: string, definition: string) => ({
  '@id': path,
  id: path.split('/').pop(),
  title,
  terms: [],
  description: '',
  definitions: [definition],
});

/** The groups of the English glossary of the acceptance fixture. */
const ENGLISH = {
  C: [
    entry('/en/glossary/climate', 'Climate', '<p>The weather over time.</p>'),
    entry(
      '/en/glossary/climate-change',
      'Climate Change',
      '<p>A lasting change of the climate.</p>',
    ),
  ],
  R: [entry('/en/glossary/rest', 'REST', '<p>A style of web interfaces.</p>')],
};

/** The English groups with a term that only an editor sees. */
const DRAFTS = {
  ...ENGLISH,
  D: [entry('/en/glossary/draft', 'Draft', '<p>Not published yet.</p>')],
};

/** The groups of the German glossary of the acceptance fixture. */
const GERMAN = {
  K: [entry('/de/glossar/klima', 'Klima', '<p>Das mittlere Wetter.</p>')],
};

const loaded = (
  path: string,
  groups: Record<string, unknown>,
  session: string | null = null,
): GlossaryViewData => ({ path, session, status: 'loaded', groups });

const failed = (
  path: string,
  session: string | null = null,
): GlossaryViewData => ({ path, session, status: 'failed' });

/** The content at a path, as Aurora's root loader gives it. */
const CONTENT: Record<string, object> = {
  '/en/glossary': {
    '@id': '/en/glossary',
    '@type': 'Glossary',
    title: 'Glossary',
    description: 'The words of this site.',
  },
  '/de/glossar': {
    '@id': '/de/glossar',
    '@type': 'Glossary',
    title: 'Glossar',
    description: '',
  },
  // A glossary whose id holds a space, which its `@id` holds
  // percent-encoded; the server's utility gives no data for it.
  '/en/my%20glossary': {
    '@id': '/en/my%20glossary',
    '@type': 'Glossary',
    title: 'My glossary',
  },
  // A glossary at the site root, whose `@id` Aurora turns into `/`.
  '/': { '@id': '/', '@type': 'Glossary', title: 'Site glossary' },
  // A glossary whose `@id` Aurora did not turn into a path of the app, as
  // when the backend names another address than `apiPath`.
  '/elsewhere': {
    '@id': 'http://backend.example/plone/elsewhere',
    '@type': 'Glossary',
    title: 'Elsewhere',
  },
};

const contentAt = (pathname: string) =>
  CONTENT[pathname] ?? {
    '@id': pathname,
    '@type': 'Document',
    title: 'Page',
    description: '',
  };

/** What the stub's root loader answers. It reads this on each run. */
interface Site {
  /** The session marker, `glossarySession` of the root loader data. */
  session: string | null;
  /**
   * `glossaryView` of the root loader data at a path: Aurora gives it on a
   * document request of a glossary, and `null` on React Router's data
   * requests of a navigation or a revalidation.
   */
  view: (pathname: string) => GlossaryViewData | null;
}

let site: Site;

/** The data of Aurora's root loader at `pathname`. */
function rootData(pathname: string) {
  return {
    content: contentAt(pathname),
    glossarySession: site.session,
    glossaryView: site.view(pathname),
    // The stub takes the locale from the path, which models Volto, whose
    // interface follows the content's language. In Aurora, `locale` is the
    // interface language, which remix-i18next detects from the request (the
    // search parameter `lng`, the cookie `aurora_language`, or
    // Accept-Language), whatever the content's language. So each test here
    // stands for a reader whose interface language matches the glossary's,
    // as the German acceptance specs ask with Accept-Language.
    locale: pathname.startsWith('/de') ? 'de' : 'en',
  };
}

/** The view data of the server at the English glossary, `null` elsewhere. */
const englishOnServer =
  (data: GlossaryViewData) =>
  (pathname: string): GlossaryViewData | null =>
    pathname === '/en/glossary' ? data : null;

/** What a test can do in the stub's page. */
const controls = {} as {
  navigate: NavigateFunction;
  revalidate: () => Promise<void>;
};

function Controller() {
  controls.navigate = useNavigate();
  controls.revalidate = useRevalidator().revalidate;
  return null;
}

/** The session marker and the titles of the terms in the DOM of a commit. */
interface Commit {
  session: unknown;
  terms: string[];
}

let commits: Commit[];

/** Records the DOM of each commit in which the root loader data change. */
function CommitProbe() {
  const data = useRouteLoaderData('root') as { glossarySession: unknown };
  useLayoutEffect(() => {
    commits.push({
      session: data.glossarySession,
      terms: Array.from(
        document.querySelectorAll('.term h3 a'),
        (link) => link.textContent ?? '',
      ),
    });
  });
  return null;
}

/**
 * Aurora's root layout: it sets the language of i18next to the locale of
 * the root loader data, as `Layout` of `@plone/aurora` does.
 */
function Root() {
  const { locale } = useRouteLoaderData('root') as { locale: string };
  const { i18n } = useTranslation();
  useEffect(() => {
    if (i18n.language !== locale) void i18n.changeLanguage(locale);
  }, [locale, i18n]);
  return <Outlet />;
}

/**
 * Aurora's content area: the view of the content's type, without props, in
 * place of the whole area, as `ContentArea` of `@plone/layout` renders it.
 */
function ContentArea() {
  const { content } = useRouteLoaderData('root') as {
    content: { '@type': string };
  };
  return (
    <>
      {content['@type'] === 'Glossary' ? <GlossaryView /> : <h1>Page</h1>}
      <CommitProbe />
      <Controller />
    </>
  );
}

const Stub = createRoutesStub([
  {
    id: 'root',
    path: '/',
    loader: ({ request }) => rootData(new URL(request.url).pathname),
    // Aurora loads its data with React Router's single fetch, which runs
    // every loader on every navigation, the root's included.
    shouldRevalidate: () => true,
    Component: Root,
    ErrorBoundary: () => <p>Error boundary</p>,
    HydrateFallback: () => null,
    children: [
      { index: true, Component: ContentArea },
      { path: '*', Component: ContentArea },
    ],
  },
]);

/** An i18next instance with the adapter's translations, in `language`. */
function i18nIn(language: string) {
  const instance = i18next.createInstance();
  void instance.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: ['common'],
    resources: { en: { common: en }, de: { common: de } },
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return instance;
}

const languageOf = (url: string) => (url.startsWith('/de') ? 'de' : 'en');

/** The app at the history `entries`, in the language of the last one. */
function app(
  entries: string[],
  options: { hydrationData?: HydrationState; strict?: boolean } = {},
): ReactNode {
  const { hydrationData, strict = false } = options;
  const ui = (
    <I18nextProvider i18n={i18nIn(languageOf(entries.at(-1) ?? '/'))}>
      <Stub
        initialEntries={entries}
        {...(hydrationData ? { hydrationData } : {})}
      />
    </I18nextProvider>
  );
  return strict ? <StrictMode>{ui}</StrictMode> : ui;
}

/** Renders the app at `url` in the browser, its root loader run there. */
async function renderAt(url: string, options: { strict?: boolean } = {}) {
  render(app([url], options));
  await screen.findByRole('heading', { level: 1 });
}

/** The server's HTML of the page at `pathname`, with its root loader data. */
function serverHTML(pathname: string) {
  return renderToString(
    app([pathname], {
      hydrationData: { loaderData: { root: rootData(pathname) } },
    }),
  );
}

/** Lets pending promises, timers of zero, and React's updates settle. */
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));

const navigate = (to: string | number) =>
  act(async () => {
    await (typeof to === 'number'
      ? controls.navigate(to)
      : controls.navigate(to));
  });

const answer = (
  request: TermsRequest | undefined,
  body: unknown,
  status = 200,
) =>
  act(async () => {
    request?.answer(body, status);
  });

const status = () => screen.getByRole('status');
const terms = () =>
  Array.from(
    document.querySelectorAll('.term h3 a'),
    (link) => link.textContent,
  );
const tryAgain = () => screen.getByRole('button', { name: 'Try again' });

/** Focuses "Try again" and presses Enter, as a keyboard user does. */
async function pressTryAgain() {
  const button = tryAgain();
  act(() => button.focus());
  await userEvent.keyboard('{Enter}');
  return button;
}

const BYPASS = /^\/@glossary-terms\/en\/glossary\?glossary-uncached=[\w.]+$/;

beforeEach(() => {
  site = { session: null, view: () => null };
  commits = [];
  config.registerComponent({
    name: 'Container',
    component: ({
      children,
      width,
    }: {
      children: ReactNode;
      width: string;
    }) => <div className={`container container--${width}`}>{children}</div>,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete config.settings['glossary'];
  window.history.replaceState(null, '', '/');
});

describe('GlossaryView on the server', () => {
  it('renders the title, the description, and the list into the HTML', () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    const html = serverHTML('/en/glossary');
    expect(html).toContain(
      '<h1 class="documentFirstHeading slate-title">Glossary</h1>',
    );
    expect(html).toContain(
      '<p class="documentDescription">The words of this site.</p>',
    );
    expect(html).toContain('<div class="container container--default">');
    expect(html).toContain('<h2 id="glossary-letter-C"');
    expect(html).toMatch(
      /<a href="\/en\/glossary\/climate-change"[^>]*>Climate Change<\/a>/,
    );
    expect(html).toContain('aria-label="Glossary index"');
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('renders a German glossary with the German strings', () => {
    site.view = (pathname) =>
      pathname === '/de/glossar' ? loaded('/de/glossar', GERMAN) : null;
    const html = serverHTML('/de/glossar');
    expect(html).toContain('aria-label="Glossar-Register"');
    expect(html).toMatch(/<a href="\/de\/glossar\/klima"[^>]*>Klima<\/a>/);
    // An empty description is not rendered.
    expect(html).not.toContain('documentDescription');
  });

  it('renders the failed state of the server data', () => {
    site.view = englishOnServer(failed('/en/glossary'));
    const html = serverHTML('/en/glossary');
    expect(html).toContain('The glossary terms could not be loaded.');
    expect(html).toContain('Try again');
  });

  it('renders the list without the alphabet navigation when it is off', () => {
    config.settings['glossary'] = { showAlphabetNavigation: false };
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const html = serverHTML('/en/glossary');
    expect(html).not.toContain('<nav');
    expect(html).toContain('<h2 id="glossary-letter-C"');
  });

  it('renders without a container when Aurora registers none', () => {
    delete (config.components as Record<string, unknown>)['Container'];
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const html = serverHTML('/en/glossary');
    expect(html).not.toContain('container');
    expect(html).toContain('<h2 id="glossary-letter-C"');
  });
});

describe('GlossaryView at hydration', () => {
  /**
   * Hydrates the server's HTML of `pathname` in the browser at `url`, with
   * the same root loader data, and returns what React reported.
   */
  async function hydrate(pathname: string, url: string, strict = false) {
    const html = serverHTML(pathname);
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);
    const consoleError = vi.spyOn(console, 'error');
    const recoverable: unknown[] = [];
    const root = await act(async () =>
      hydrateRoot(
        container,
        app([url], {
          hydrationData: { loaderData: { root: rootData(pathname) } },
          strict,
        }),
        { onRecoverableError: (error) => recoverable.push(error) },
      ),
    );
    await settle();
    const reported = {
      recoverable,
      errors: consoleError.mock.calls,
      terms: terms(),
    };
    act(() => root.unmount());
    container.remove();
    return reported;
  }

  it.each([
    ['/en/glossary', '/en/glossary'],
    ['/en/glossary', '/en/glossary#glossary-letter-C'],
    ['/de/glossar', '/de/glossar'],
  ])(
    'renders the HTML of %s at %s again, without a mismatch and without a request',
    async (pathname, url) => {
      site.view = (path) =>
        path === '/de/glossar'
          ? loaded('/de/glossar', GERMAN)
          : loaded('/en/glossary', ENGLISH);
      const server = stubFetch();
      const reported = await hydrate(pathname, url);
      expect(reported.recoverable).toEqual([]);
      expect(reported.errors).toEqual([]);
      expect(reported.terms.length).toBeGreaterThan(0);
      expect(server.fetch).not.toHaveBeenCalled();
    },
  );

  // Aurora hydrates inside StrictMode, which runs each effect twice in
  // development.
  it('makes no request under StrictMode either', async () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    const reported = await hydrate('/en/glossary', '/en/glossary', true);
    expect(reported.recoverable).toEqual([]);
    expect(reported.errors).toEqual([]);
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('hydrates the failed state without a mismatch and without a request', async () => {
    site.view = englishOnServer(failed('/en/glossary'));
    const server = stubFetch();
    const reported = await hydrate('/en/glossary', '/en/glossary');
    expect(reported.recoverable).toEqual([]);
    expect(reported.errors).toEqual([]);
    expect(server.fetch).not.toHaveBeenCalled();
  });
});

describe('GlossaryView in the browser', () => {
  it('shows the terms of the root loader data without a request', async () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    await renderAt('/en/glossary');
    expect(terms()).toEqual(['Climate', 'Climate Change', 'REST']);
    expect(
      screen.getByRole('navigation', { name: 'Glossary index' }),
    ).toBeInTheDocument();
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('names the alphabet navigation in German', async () => {
    site.view = (pathname) =>
      pathname === '/de/glossar' ? loaded('/de/glossar', GERMAN) : null;
    await renderAt('/de/glossar');
    expect(
      screen.getByRole('navigation', { name: 'Glossar-Register' }),
    ).toBeInTheDocument();
    expect(terms()).toEqual(['Klima']);
  });

  it('has no alphabet navigation when the setting turns it off', async () => {
    config.settings['glossary'] = { showAlphabetNavigation: false };
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    await renderAt('/en/glossary');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(terms()).toHaveLength(3);
  });

  // The backend answers `items: {}` for a glossary without terms, the state
  // of every new glossary, and the server gives it as loaded without groups.
  it('says that a glossary without terms has none, from the root loader data', async () => {
    site.view = englishOnServer(loaded('/en/glossary', {}));
    const server = stubFetch();
    await renderAt('/en/glossary');
    expect(status()).toHaveTextContent('This glossary has no terms yet.');
    expect(terms()).toEqual([]);
    expect(screen.queryByRole('button')).toBeNull();
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('says that a glossary without terms has none, from the answer of the route', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await answer(server.requests[0], loaded('/en/glossary', {}));
    await waitFor(() =>
      expect(status()).toHaveTextContent('This glossary has no terms yet.'),
    );
    expect(terms()).toEqual([]);
    expect(screen.queryByRole('button')).toBeNull();
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  it('requests data of the root loader for another glossary itself', async () => {
    site.view = () => loaded('/de/glossar', GERMAN);
    const server = stubFetch();
    await renderAt('/en/glossary');
    expect(terms()).toEqual([]);
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);
  });
});

describe('GlossaryView with "Try again"', () => {
  beforeEach(() => {
    site.view = englishOnServer(failed('/en/glossary'));
  });

  it('shows the failed state of the root loader data, and requests nothing', async () => {
    const server = stubFetch();
    await renderAt('/en/glossary');
    expect(status()).toHaveTextContent(
      'The glossary terms could not be loaded.',
    );
    expect(tryAgain()).toBeInTheDocument();
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('loads again from the keyboard, then moves the focus to the list and announces it', async () => {
    const server = stubFetch();
    await renderAt('/en/glossary');
    const button = await pressTryAgain();
    expect(status()).toHaveTextContent('Loading the glossary terms…');
    expect(status()).not.toHaveTextContent('could not be loaded');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(button);
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);

    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-C'),
      ),
    );
    expect(status()).toHaveTextContent('The glossary terms have been loaded.');
    expect(terms()).toHaveLength(3);
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  it('keeps the focus on "Try again" when the retry fails again', async () => {
    const server = stubFetch();
    await renderAt('/en/glossary');
    await pressTryAgain();
    await answer(server.requests[0], failed('/en/glossary'), 502);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(document.activeElement).toBe(tryAgain());
    expect(tryAgain()).not.toHaveAttribute('aria-disabled');
    await settle();
    expect(server.urls()).toHaveLength(1);
  });
});

describe('GlossaryView after a navigation in the app', () => {
  it('requests the glossary once and shows nothing until the answer', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await screen.findByRole('heading', { level: 1, name: 'Glossary' });
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);
    expect(terms()).toEqual([]);
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByRole('button')).toBeNull();

    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  it('focuses the letter of the hash when the answer arrives', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary#glossary-letter-R');
    expect(document.getElementById('glossary-letter-R')).toBeNull();
    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-R'),
      ),
    );
  });

  it('focuses the letter of the hash when the reader comes back to it', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary#glossary-letter-R');
    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await navigate('/en/page');
    await navigate(-1);
    // The browser's address, which the view reads after Back.
    window.history.replaceState(null, '', '/en/glossary#glossary-letter-R');
    expect(server.urls()).toHaveLength(2);
    await answer(server.requests[1], loaded('/en/glossary', ENGLISH));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById('glossary-letter-R'),
      ),
    );
  });

  it('asks for the site root without a path after the prefix', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/');
    await screen.findByRole('heading', { level: 1, name: 'Site glossary' });
    expect(server.urls()).toEqual(['/@glossary-terms']);
    await answer(server.requests[0], loaded('/', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
  });

  it('shows the failed state, without a request, for content without a path of the app', async () => {
    const server = stubFetch();
    await renderAt('/elsewhere');
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    await pressTryAgain();
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('aborts its request when the reader leaves the glossary', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await navigate('/en/page');
    expect(server.requests[0]?.signal?.aborted).toBe(true);
  });

  // Aurora renders inside StrictMode, which runs each effect twice in
  // development: the first request is aborted, the second one counts.
  it('shows the answer of the request that counts under StrictMode', async () => {
    const server = stubFetch();
    await renderAt('/en/page', { strict: true });
    await navigate('/en/glossary');
    const live = server.requests.filter(({ signal }) => !signal?.aborted);
    expect(live.map(({ url }) => url)).toEqual([
      '/@glossary-terms/en/glossary',
    ]);
    await answer(live[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
  });
});

describe('GlossaryView between two glossaries', () => {
  it('drops the late answer of the glossary it left and shows the other one', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await navigate('/de/glossar');
    await screen.findByRole('heading', { level: 1, name: 'Glossar' });
    expect(server.urls()).toEqual([
      '/@glossary-terms/en/glossary',
      '/@glossary-terms/de/glossar',
    ]);
    expect(server.requests[0]?.signal?.aborted).toBe(true);

    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await settle();
    expect(terms()).toEqual([]);

    await answer(server.requests[1], loaded('/de/glossar', GERMAN));
    await waitFor(() => expect(terms()).toEqual(['Klima']));
    await waitFor(() =>
      expect(
        screen.getByRole('navigation', { name: 'Glossar-Register' }),
      ).toBeInTheDocument(),
    );
  });

  it('never shows the list of the glossary it left', async () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    await renderAt('/en/glossary');
    commits = [];
    site.view = () => null;
    await navigate('/de/glossar');
    await screen.findByRole('heading', { level: 1, name: 'Glossar' });
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.every(({ terms: titles }) => titles.length === 0)).toBe(
      true,
    );
    expect(server.urls()).toEqual(['/@glossary-terms/de/glossar']);
  });

  // Aurora keeps the view mounted from one glossary to the next, as Volto
  // does not: the retry of the glossary that the reader left is not the
  // other glossary's.
  it('does not carry a running retry over to the other glossary', async () => {
    site.view = englishOnServer(failed('/en/glossary'));
    const server = stubFetch();
    await renderAt('/en/glossary');
    await pressTryAgain();
    expect(status()).toHaveTextContent('Loading the glossary terms…');

    await navigate('/de/glossar');
    await screen.findByRole('heading', { level: 1, name: 'Glossar' });
    expect(server.urls()).toEqual([
      '/@glossary-terms/en/glossary',
      '/@glossary-terms/de/glossar',
    ]);
    expect(server.requests[0]?.signal?.aborted).toBe(true);
    // The other glossary never failed: no loading of a retry, no button.
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByRole('button')).toBeNull();

    await answer(server.requests[1], loaded('/de/glossar', GERMAN));
    await waitFor(() => expect(terms()).toEqual(['Klima']));
    await settle();
    // Nothing the reader did on this glossary moves the focus or speaks.
    expect(document.activeElement).not.toBe(
      document.getElementById('glossary-letter-K'),
    );
    expect(document.activeElement).toBe(document.body);
    expect(status()).toBeEmptyDOMElement();
  });

  it('does not announce the other glossary after a successful retry', async () => {
    site.view = englishOnServer(failed('/en/glossary'));
    const server = stubFetch();
    await renderAt('/en/glossary');
    await pressTryAgain();
    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms have been loaded.',
      ),
    );

    await navigate('/de/glossar');
    await screen.findByRole('heading', { level: 1, name: 'Glossar' });
    expect(status()).toBeEmptyDOMElement();

    await answer(server.requests[1], loaded('/de/glossar', GERMAN));
    await waitFor(() => expect(terms()).toEqual(['Klima']));
    await settle();
    expect(status()).toBeEmptyDOMElement();
  });
});

describe('GlossaryView after a revalidation', () => {
  beforeEach(() => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
  });

  /** A write from Aurora's toolbar: React Router loads the page's data again. */
  async function revalidate() {
    site.view = () => null;
    await act(() => controls.revalidate());
  }

  it('requests once more and keeps the list until the answer', async () => {
    const server = stubFetch();
    await renderAt('/en/glossary');
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();

    await revalidate();
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);
    expect(terms()).toEqual(['Climate', 'Climate Change', 'REST']);

    await answer(server.requests[0], loaded('/en/glossary', { R: ENGLISH.R }));
    await waitFor(() => expect(terms()).toEqual(['REST']));
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  // A recorded limit, open until the core's list view gets a design for it
  // in both adapters. A reload that starts from the failed state keeps the
  // failure and "Try again" on screen until its answer arrives: the button
  // is marked `aria-disabled` but looks enabled, because the core has no
  // style for `aria-disabled`, and a press on it does nothing. When the
  // reload succeeds, the button disappears without an announcement, and a
  // keyboard focus on it falls back to the body, so the reader has to find
  // the list again. Version 1 loses the same focus, already when the reload
  // starts.
  it('keeps a disabled "Try again" during a reload from the failed state, then drops it with its focus (a recorded limit)', async () => {
    site.view = englishOnServer(failed('/en/glossary'));
    const server = stubFetch();
    await renderAt('/en/glossary');
    const button = tryAgain();
    act(() => button.focus());

    await revalidate();
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);
    expect(status()).toHaveTextContent(
      'The glossary terms could not be loaded.',
    );
    expect(tryAgain()).toBe(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(button);

    // A press during the reload starts nothing and announces nothing.
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(server.urls()).toHaveLength(1);
    expect(status()).toHaveTextContent(
      'The glossary terms could not be loaded.',
    );
    expect(status()).not.toHaveTextContent('Loading the glossary terms…');

    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(status()).toBeEmptyDOMElement();
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  it('shows the failed state when the reload fails, and requests nothing more by itself', async () => {
    const server = stubFetch();
    await renderAt('/en/glossary');
    await revalidate();
    await answer(server.requests[0], failed('/en/glossary'), 502);
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(terms()).toEqual([]);
    expect(tryAgain()).toBeInTheDocument();
    await settle();
    expect(server.urls()).toHaveLength(1);
  });
});

describe('GlossaryView and the session', () => {
  it('hides the terms of the old session in the render of the change and requests them without a bypass', async () => {
    site.session = 'editor';
    site.view = englishOnServer(loaded('/en/glossary', DRAFTS, 'editor'));
    const server = stubFetch();
    await renderAt('/en/glossary');
    expect(terms()).toContain('Draft');

    // The reader logs out in another tab; the next navigation's data have
    // no marker.
    site.session = null;
    site.view = () => null;
    await navigate('/en/glossary');
    const anonymous = commits.filter(({ session }) => session === null);
    expect(anonymous.length).toBeGreaterThan(0);
    expect(anonymous.every(({ terms: titles }) => titles.length === 0)).toBe(
      true,
    );
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);

    await answer(server.requests[0], loaded('/en/glossary', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
    expect(terms()).not.toContain('Draft');
  });

  it('drops the answer of a retry that started before the session changed', async () => {
    site.session = 'editor';
    site.view = englishOnServer(failed('/en/glossary', 'editor'));
    const server = stubFetch();
    await renderAt('/en/glossary');
    await pressTryAgain();
    expect(server.urls()).toEqual([expect.stringMatching(BYPASS)]);

    site.session = null;
    site.view = () => null;
    await navigate('/en/glossary');
    expect(server.requests[0]?.signal?.aborted).toBe(true);
    expect(server.urls()[1]).toBe('/@glossary-terms/en/glossary');

    await answer(server.requests[0], loaded('/en/glossary', DRAFTS, 'editor'));
    await settle();
    expect(terms()).toEqual([]);

    await answer(server.requests[1], loaded('/en/glossary', ENGLISH));
    await waitFor(() => expect(terms()).toHaveLength(3));
    expect(
      commits.every(({ terms: titles }) => !titles.includes('Draft')),
    ).toBe(true);
  });

  it('requests again with the new marker when the marker changes while a request runs', async () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    await renderAt('/en/glossary');
    // A write from the toolbar loads the page's data again.
    site.view = () => null;
    await act(() => controls.revalidate());
    expect(server.urls()).toEqual(['/@glossary-terms/en/glossary']);

    // The reader logs in in another tab before the answer arrives.
    site.session = 'editor';
    await navigate('/en/glossary');
    expect(server.requests[0]?.signal?.aborted).toBe(true);
    expect(server.urls()[1]).toMatch(BYPASS);

    await answer(server.requests[0], loaded('/en/glossary', { R: ENGLISH.R }));
    await settle();
    expect(terms()).toHaveLength(3);
    await answer(server.requests[1], loaded('/en/glossary', DRAFTS, 'editor'));
    await waitFor(() => expect(terms()).toContain('Draft'));
  });

  it('keeps showing terms requested without a login after a login', async () => {
    site.view = englishOnServer(loaded('/en/glossary', ENGLISH));
    const server = stubFetch();
    await renderAt('/en/glossary');
    site.session = 'editor';
    site.view = () => null;
    await navigate('/en/glossary');
    expect(terms()).toHaveLength(3);
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('shows no terms that the answer names for another session', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await answer(server.requests[0], loaded('/en/glossary', DRAFTS, 'other'));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(terms()).toEqual([]);
    await settle();
    expect(server.urls()).toHaveLength(1);
  });

  it('bypasses caches with a parameter of its own in each request of a login', async () => {
    site.session = 'editor';
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await answer(server.requests[0], failed('/en/glossary', 'editor'), 502);
    await waitFor(() => expect(tryAgain()).toBeInTheDocument());
    await pressTryAgain();
    const urls = server.urls();
    expect(urls).toEqual([
      expect.stringMatching(BYPASS),
      expect.stringMatching(BYPASS),
    ]);
    expect(urls[0]).not.toBe(urls[1]);
  });

  it('adds no parameter without a login', async () => {
    const server = stubFetch();
    await renderAt('/en/page');
    await navigate('/en/glossary');
    await answer(server.requests[0], failed('/en/glossary'), 502);
    await waitFor(() => expect(tryAgain()).toBeInTheDocument());
    await pressTryAgain();
    expect(server.urls()).toEqual([
      '/@glossary-terms/en/glossary',
      '/@glossary-terms/en/glossary',
    ]);
  });
});

describe('GlossaryView when the request fails', () => {
  it.each<[string, (request: TermsRequest) => void]>([
    ['a status 500', (request) => request.answer({}, 500)],
    ['a network error', (request) => request.fail(new TypeError('offline'))],
    [
      'an answer without a status',
      (request) => request.answer({ path: '/en/glossary' }),
    ],
    ['an answer that is no object', (request) => request.answer('glossary')],
    [
      'an answer for another glossary',
      (request) => request.answer(loaded('/de/glossar', GERMAN)),
    ],
    [
      'an answer without groups',
      (request) =>
        request.answer({
          path: '/en/glossary',
          session: null,
          status: 'loaded',
        }),
    ],
    [
      'an answer with a session of another type',
      (request) =>
        request.answer({ ...loaded('/en/glossary', ENGLISH), session: 7 }),
    ],
  ])(
    'shows the failed state after %s, without the error boundary and without a request of its own',
    async (_name, respond) => {
      const server = stubFetch();
      await renderAt('/en/page');
      await navigate('/en/glossary');
      await act(async () => {
        if (server.requests[0]) respond(server.requests[0]);
      });
      await waitFor(() =>
        expect(status()).toHaveTextContent(
          'The glossary terms could not be loaded.',
        ),
      );
      expect(tryAgain()).toBeInTheDocument();
      expect(screen.queryByText('Error boundary')).toBeNull();
      expect(terms()).toEqual([]);
      await settle();
      expect(server.urls()).toHaveLength(1);
    },
  );
});

describe('GlossaryView of a glossary whose id is percent-encoded', () => {
  // A recorded limit, which the tooltip route shares. Plone allows a space,
  // `(`, `)`, `$`, `,`, and `@` inside an id, and the content's `@id` then
  // holds them percent-encoded, such as `/en/my%20glossary`. The server's
  // utility loads no data for such an `@id`, so the view requests the route,
  // and the route answers with the path that React Router decoded,
  // `/en/my glossary`, which the view does not take for its glossary's. The
  // reader gets the failed state, and "Try again" fails the same way. One
  // normal form of a content path for both routes is later work.
  it('shows the failed state, also after "Try again" (a recorded limit)', async () => {
    const server = stubFetch();
    await renderAt('/en/my%20glossary');
    expect(server.urls()).toEqual(['/@glossary-terms/en/my%20glossary']);
    await answer(server.requests[0], loaded('/en/my glossary', ENGLISH));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(terms()).toEqual([]);

    await pressTryAgain();
    expect(server.urls()).toHaveLength(2);
    await answer(server.requests[1], loaded('/en/my glossary', ENGLISH));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'The glossary terms could not be loaded.',
      ),
    );
    expect(terms()).toEqual([]);
    expect(tryAgain()).toBeInTheDocument();
  });
});
