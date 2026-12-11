import { BYPASS_PARAMETER, uncachedPath } from './requests';

// A request of a logged-in reader carries a query parameter that changes
// with each request, so that no cache answers it. Both adapters add it with
// uncachedPath; each decides on its own when a reader is logged in.
describe('requests of a logged-in reader bypass caches', () => {
  const BYPASS = /^glossary-uncached=[^&=]+$/;
  /** The query string of `path`, without the question mark. */
  const queryOf = (path: string) => path.split('?')[1];

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names the parameter glossary-uncached', () => {
    expect(BYPASS_PARAMETER).toBe('glossary-uncached');
  });

  it('adds the parameter to the path', () => {
    const tooltip = uncachedPath('/de/@tooltip_terms');
    expect(tooltip).toMatch(/^\/de\/@tooltip_terms\?/);
    expect(queryOf(tooltip)).toMatch(BYPASS);
    expect(uncachedPath('/@tooltip_terms')).toMatch(
      /^\/@tooltip_terms\?glossary-uncached=[^&=]+$/,
    );
    const terms = uncachedPath('/de/glossar/@glossary_terms');
    expect(terms).toMatch(/^\/de\/glossar\/@glossary_terms\?/);
    expect(queryOf(terms)).toMatch(BYPASS);
  });

  it('gives each request a value of its own, with nothing of the user in it', () => {
    const paths = [
      uncachedPath('/de/@tooltip_terms'),
      uncachedPath('/de/@tooltip_terms'),
      uncachedPath('/de/glossar/@glossary_terms'),
      uncachedPath('/de/glossar/@tooltip_terms'),
    ];
    const values = paths.map((path) => queryOf(path).split('=')[1]);
    expect(new Set(values).size).toBe(values.length);
    // A time and a counter, and nothing else.
    values.forEach((value) => expect(value).toMatch(/^[0-9a-z]+\.\d+$/));
  });

  it('gives two requests in the same millisecond different values', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1796072915000);
    const first = uncachedPath('/de/@tooltip_terms');
    const second = uncachedPath('/de/@tooltip_terms');
    expect(first).not.toBe(second);
    expect(queryOf(first).split('=')[1]?.split('.')[0]).toBe(
      queryOf(second).split('=')[1]?.split('.')[0],
    );
  });
});
