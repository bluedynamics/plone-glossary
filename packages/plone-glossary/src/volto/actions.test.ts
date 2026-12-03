import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';
import { getGlossaryTerms, getTooltipTerms } from './actions';

describe('actions', () => {
  it('requests tooltip terms below the navroot', () => {
    expect(getTooltipTerms('/de')).toEqual({
      type: GET_GLOSSARY_TOOLTIP_TERMS,
      navroot: '/de',
      mark: {},
      request: { op: 'get', path: '/de/@tooltip_terms' },
    });
    expect(getTooltipTerms('').request.path).toBe('/@tooltip_terms');
    // Each request has a mark of its own, so a late answer to an earlier
    // request for the same key is told apart.
    expect(getTooltipTerms('/de').mark).not.toBe(getTooltipTerms('/de').mark);
  });

  it('requests the glossary terms and their filtered definitions below the path', () => {
    expect(getGlossaryTerms('/de/glossar')).toEqual({
      type: GET_GLOSSARY_TERMS,
      path: '/de/glossar',
      mark: {},
      request: [
        { op: 'get', path: '/de/glossar/@glossary_terms' },
        { op: 'get', path: '/de/glossar/@tooltip_terms' },
      ],
    });
    expect(getGlossaryTerms('/de').mark).not.toBe(getGlossaryTerms('/de').mark);
  });
});

// A request of a logged-in reader carries a query parameter that
// changes with each request, so that no cache answers it; a request without
// a login carries none.
describe('requests of a logged-in reader bypass caches', () => {
  const BYPASS = /^glossary-uncached=[^&=]+$/;
  /** The query string of `path`, without the question mark. */
  const queryOf = (path: string) => path.split('?')[1];
  const pathsOf = (action: { request: unknown }) =>
    (Array.isArray(action.request) ? action.request : [action.request]).map(
      (request: { path: string }) => request.path,
    );
  const setCookie = (cookie: string) => {
    document.cookie = `${cookie}; path=/`;
    const name = cookie.split('=')[0];
    onTestFinished(() => {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('adds the parameter to every request of a session with a token', () => {
    const tooltip = getTooltipTerms('/de', 'jane');
    expect(tooltip.request.path).toMatch(/^\/de\/@tooltip_terms\?/);
    expect(queryOf(tooltip.request.path)).toMatch(BYPASS);
    expect(getTooltipTerms('', 'jane').request.path).toMatch(
      /^\/@tooltip_terms\?glossary-uncached=[^&=]+$/,
    );
    const [terms, definitions] = pathsOf(
      getGlossaryTerms('/de/glossar', 'jane'),
    );
    expect(terms).toMatch(/^\/de\/glossar\/@glossary_terms\?/);
    expect(definitions).toMatch(/^\/de\/glossar\/@tooltip_terms\?/);
    expect(queryOf(terms)).toMatch(BYPASS);
    expect(queryOf(definitions)).toMatch(BYPASS);
  });

  it('gives each request a value of its own, with nothing of the user in it', () => {
    const paths = [
      getTooltipTerms('/de', 'jane').request.path,
      getTooltipTerms('/de', 'jane').request.path,
      ...pathsOf(getGlossaryTerms('/de/glossar', 'jane')),
      ...pathsOf(getGlossaryTerms('/de/glossar', 'jane')),
    ];
    const values = paths.map((path) => queryOf(path).split('=')[1]);
    expect(new Set(values).size).toBe(values.length);
    values.forEach((value) => expect(value).not.toContain('jane'));
  });

  it.each(['auth_token=abc', '__ac=abc'])(
    'adds the parameter without a token when the cookie %s exists',
    (cookie) => {
      setCookie('other=1');
      setCookie(cookie);
      expect(queryOf(getTooltipTerms('/de').request.path)).toMatch(BYPASS);
      pathsOf(getGlossaryTerms('/de/glossar')).forEach((path) =>
        expect(queryOf(path)).toMatch(BYPASS),
      );
    },
  );

  it('adds no parameter without a token and without such a cookie', () => {
    setCookie('auth_token_other=1');
    setCookie('my__ac=1');
    expect(getTooltipTerms('/de').request.path).toBe('/de/@tooltip_terms');
    expect(pathsOf(getGlossaryTerms('/de/glossar'))).toEqual([
      '/de/glossar/@glossary_terms',
      '/de/glossar/@tooltip_terms',
    ]);
  });

  it('does not throw without a document, as on the server', () => {
    vi.stubGlobal('document', undefined);
    expect(getTooltipTerms('/de').request.path).toBe('/de/@tooltip_terms');
    expect(queryOf(getTooltipTerms('/de', 'jane').request.path)).toMatch(
      BYPASS,
    );
  });

  it('does not throw when reading the cookies throws', () => {
    vi.spyOn(document, 'cookie', 'get').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getTooltipTerms('/de').request.path).toBe('/de/@tooltip_terms');
    expect(queryOf(getTooltipTerms('/de', 'jane').request.path)).toMatch(
      BYPASS,
    );
  });
});
