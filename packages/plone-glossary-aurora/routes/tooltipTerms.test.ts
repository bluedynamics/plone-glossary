// @vitest-environment node
import { apiRequest } from '@plone/client';
import type PloneClient from '@plone/client';
import config from '@plone/registry';
import { ploneClientContext } from '@plone/react-router/context';
import { matchRoutes, RouterContextProvider } from 'react-router';
import { jwt } from '../test-utils';
import { headers, loader, type TermsAnswer } from './tooltipTerms';

vi.mock('@plone/client', () => ({ apiRequest: vi.fn() }));

const API_PATH = 'http://b/plone';
const ROUTE = '/@glossary-tooltip-terms';
const request = vi.mocked(apiRequest);

/** An answer of the backend with `data` and the headers `headers`. */
const backend = (data: unknown, headers: Record<string, string> = {}) => ({
  status: 200,
  statusText: 'OK',
  headers,
  data,
});

/** The client of a request, as Aurora's middleware puts it into the context. */
const clientWith = (token?: string) =>
  ({ config: { apiPath: API_PATH, token } }) as unknown as PloneClient;

/** The URL `url` as React Router gives it to a loader, without `.data`. */
const normalized = (url: string) => {
  const result = new URL(url);
  result.pathname = result.pathname.replace(/\.data$/, '');
  return result;
};

/**
 * The arguments of the loader for the URL `url`, with the splat that
 * React Router passes for it, unless `splat` names another one.
 */
function argsFor(
  url: string,
  {
    client = clientWith(),
    splat = matchRoutes([{ path: `${ROUTE}/*` }], normalized(url).pathname)?.[0]
      ?.params['*'],
  }: { client?: PloneClient | null; splat?: string | undefined } = {},
) {
  const context = new RouterContextProvider();
  if (client) context.set(ploneClientContext, client);
  return {
    request: new Request(url),
    url: normalized(url),
    pattern: `${ROUTE}/*`,
    params: splat === undefined ? {} : { '*': splat },
    context,
  };
}

/** The loader's answer for `args`: its data, its headers, and its status. */
async function load(args: ReturnType<typeof argsFor>) {
  const result = await loader(args);
  return {
    answer: result.data as TermsAnswer,
    headers: new Headers(result.init?.headers),
    status: result.init?.status ?? 200,
  };
}

const terms = [
  {
    term: 'Plone',
    definition: [
      '<p>A <a href="http://b/plone/en/cms">CMS</a> <img src="http://b/plone/++api++/en/i.png" alt=""></p>',
    ],
  },
];
const appTerms = [
  {
    term: 'Plone',
    definition: [
      '<p>A <a href="/en/cms">CMS</a> <img src="/en/i.png" alt=""></p>',
    ],
  },
];

beforeAll(() => {
  (config.settings as { apiPath?: string }).apiPath = API_PATH;
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  request.mockReset();
});

describe('the terms of a reader who is not logged in', () => {
  it('are requested for the content path, with the answer and the cache rule of the backend', async () => {
    const client = clientWith();
    request.mockResolvedValue(
      backend({ items: terms }, { 'cache-control': 'public, max-age=10' }),
    );
    const { answer, headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en`, { client }),
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('get', '/en/@tooltip_terms', {
      config: client.config,
    });
    expect(answer).toEqual({ path: '/en', session: null, items: appTerms });
    expect(headers.get('Cache-Control')).toBe('public, max-age=10');
    expect(headers.get('Vary')).toBe('Cookie');
    expect(status).toBe(200);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('are not stored when the backend says nothing about caches', async () => {
    request.mockResolvedValue(backend({ items: terms }));
    const { answer, headers } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en`),
    );
    expect(answer.items).toEqual(appTerms);
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(headers.get('Vary')).toBe('Cookie');
  });

  it('are requested for the site root', async () => {
    request.mockResolvedValue(backend({ items: terms }));
    // The splat is empty, or missing.
    const withoutSplat = {
      ...argsFor(`http://localhost:3000${ROUTE}`),
      params: {},
    };
    for (const args of [
      argsFor(`http://localhost:3000${ROUTE}`),
      argsFor(`http://localhost:3000${ROUTE}/`),
      argsFor(`http://localhost:3000${ROUTE}/`, { splat: '' }),
      withoutSplat,
    ]) {
      request.mockClear();
      const { answer } = await load(args);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0]?.[1]).toBe('/@tooltip_terms');
      expect(answer).toEqual({ path: '/', session: null, items: appTerms });
    }
  });
});

describe('the terms of a logged-in reader', () => {
  const token = jwt({ sub: 'admin', exp: 1 });

  it('are requested with the login and past every cache, and are kept by none', async () => {
    const client = clientWith(token);
    request.mockResolvedValue(
      backend({ items: terms }, { 'cache-control': 'public, max-age=10' }),
    );
    const { answer, headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en`, { client }),
    );
    expect(request).toHaveBeenCalledTimes(1);
    const [method, path, options] = request.mock.calls[0] ?? [];
    expect(method).toBe('get');
    expect(path).toMatch(/^\/en\/@tooltip_terms\?glossary-uncached=[^&=]+$/);
    expect(options).toEqual({ config: client.config });
    expect(answer).toEqual({ path: '/en', session: 'admin', items: appTerms });
    expect(headers.get('Cache-Control')).toBe('private, no-store');
    expect(headers.get('Vary')).toBe('Cookie');
    expect(status).toBe(200);
  });

  it('get a parameter of their own in every request', async () => {
    request.mockResolvedValue(backend({ items: terms }));
    const args = () =>
      argsFor(`http://localhost:3000${ROUTE}/en`, {
        client: clientWith(token),
      });
    await load(args());
    await load(args());
    const [first, second] = request.mock.calls.map(([, path]) => path);
    expect(first).not.toBe(second);
  });

  it('belong to the session of a token without a user id, which is not the token', async () => {
    request.mockResolvedValue(backend({ items: terms }));
    const { answer } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en`, {
        client: clientWith('not-a-token'),
      }),
    );
    expect(answer.session).toMatch(/^[0-9a-f]{64}$/);
  });
});

/** Whether the loader answered without terms, as after a failure. */
async function expectNoTerms(
  args: ReturnType<typeof argsFor>,
  { path, session = null }: { path: string; session?: string | null },
) {
  const { answer, headers, status } = await load(args);
  expect(answer).toEqual({ path, session, items: [] });
  expect(headers.get('Cache-Control')).toBe('no-store');
  expect(headers.get('Vary')).toBe('Cookie');
  expect(status).toBe(200);
}

// The splat as React Router passes it, also for a URL that the URL parser
// would have normalized.
describe('a crafted path', () => {
  it.each([
    ['..'],
    ['en/../x'],
    ['en/./x'],
    ['en//x'],
    ['en/'],
    ['@users'],
    ['en/@search'],
    ['++api++/en'],
    ['en/%2e%2e'],
    ['en/a?b'],
    ['en/a#b'],
    ['en\\x'],
    ['en/a\u0000b'],
    ['en%2Fx'],
  ])('%j requests nothing', async (splat) => {
    await expectNoTerms(
      argsFor(`http://localhost:3000${ROUTE}/en`, { splat }),
      { path: `/${splat}` },
    );
    expect(request).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  // React Router 8 turns an encoded slash in a splat into a slash, a doubly
  // encoded one too, so the splat alone looks like a content path.
  it.each([
    [`${ROUTE}/en%2Fx`],
    [`${ROUTE}/en%2fx`],
    [`${ROUTE}/en%252Fx`],
    [`${ROUTE}/en%2Fx.data`],
  ])('%s, with an encoded slash, requests nothing', async (path) => {
    const args = argsFor(`http://localhost:3000${path}`);
    expect(args.params['*']).toMatch(/^en\/x/);
    await expectNoTerms(args, { path: `/${args.params['*']}` });
    expect(request).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});

describe('a failure', () => {
  const token = jwt({ sub: 'admin', exp: 1 });
  const args = () =>
    argsFor(`http://localhost:3000${ROUTE}/en`, { client: clientWith(token) });

  /** The text that the failure logged, which must not hold the token. */
  const logged = () => {
    expect(console.error).toHaveBeenCalledTimes(1);
    const text = vi
      .mocked(console.error)
      .mock.calls.flat()
      .map((part) => String(part))
      .join(' ');
    expect(text).not.toContain(token);
    expect(text).not.toContain(token.split('.')[1]);
    return text;
  };

  it.each([
    ['an answer of 401, for an expired login', { status: 401, data: {} }],
    ['an answer of 500', { status: 500, data: 'Server Error' }],
    [
      'a network error',
      { status: 'ERR_NETWORK', data: undefined, location: undefined },
    ],
    ['an error that names the token', new Error(`bad token ${token}`)],
  ])('answers without terms after %s', async (_, rejection) => {
    request.mockRejectedValue(rejection);
    await expectNoTerms(args(), { path: '/en', session: 'admin' });
    logged();
  });

  it('names the status of a rejected request in the log', async () => {
    request.mockRejectedValue({ status: 401, data: {} });
    await load(args());
    expect(logged()).toContain('401');
  });

  it.each([
    ['an answer that is no object', 'Not Found'],
    ['an empty answer', ''],
    ['an answer of null', null],
    ['an answer without items', {}],
    ['an answer whose items are no list', { items: 'Plone' }],
    ['an answer whose items are an object', { items: { term: 'Plone' } }],
  ])('answers without terms after %s', async (_, data) => {
    request.mockResolvedValue(backend(data, { 'cache-control': 'public' }));
    await expectNoTerms(args(), { path: '/en', session: 'admin' });
    logged();
  });

  it('answers without terms, and requests nothing, without a client', async () => {
    await expectNoTerms(
      argsFor(`http://localhost:3000${ROUTE}/en`, { client: null }),
      { path: '/en' },
    );
    expect(request).not.toHaveBeenCalled();
    logged();
  });
});

describe('items of another shape', () => {
  it('are passed on as they are, for the matcher, which leaves them out', async () => {
    const odd = [
      null,
      'Plone',
      { term: 'Volto' },
      { term: 'Zope', definition: 'not a list' },
      { term: 'Aurora', definition: [7, '<a href="http://b/plone/a">a</a>'] },
    ];
    request.mockResolvedValue(backend({ items: odd }));
    const { answer } = await load(argsFor(`http://localhost:3000${ROUTE}/en`));
    expect(answer.items).toEqual([
      null,
      'Plone',
      { term: 'Volto' },
      { term: 'Zope', definition: 'not a list' },
      { term: 'Aurora', definition: [7, '<a href="/a">a</a>'] },
    ]);
    expect(console.error).not.toHaveBeenCalled();
  });
});

// React Router's own data request of the route, to `<path>.data`, takes the
// headers of a route from its `headers` export alone. The browser's loader
// requests the route itself, whose answer has the loader's headers anyway.
describe('headers', () => {
  it("are the loader's", () => {
    const loaderHeaders = new Headers({
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    });
    expect(
      headers({
        loaderHeaders,
        parentHeaders: new Headers({ 'Cache-Control': 'public' }),
        actionHeaders: new Headers(),
        errorHeaders: undefined,
      }),
    ).toBe(loaderHeaders);
  });
});
