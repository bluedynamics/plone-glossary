// @vitest-environment node
import { apiRequest } from '@plone/client';
import type PloneClient from '@plone/client';
import config from '@plone/registry';
import { ploneClientContext } from '@plone/react-router/context';
import { matchRoutes, RouterContextProvider } from 'react-router';
import type { GlossaryViewData } from '../server/glossaryView.server';
import { jwt } from '../test-utils';
import { headers, loader } from './glossaryTerms';

vi.mock('@plone/client', () => ({ apiRequest: vi.fn() }));

const API_PATH = 'http://b/plone';
const ROUTE = '/@glossary-terms';
const request = vi.mocked(apiRequest);

const clientWith = (token?: string) =>
  ({ config: { apiPath: API_PATH, token } }) as unknown as PloneClient;

/** The arguments of the loader for `url`, with the splat React Router finds. */
function argsFor(
  url: string,
  {
    client = clientWith(),
    splat = matchRoutes([{ path: `${ROUTE}/*` }], new URL(url).pathname)?.[0]
      ?.params['*'],
  }: { client?: PloneClient | null; splat?: string | undefined } = {},
) {
  const context = new RouterContextProvider();
  if (client) context.set(ploneClientContext, client);
  return {
    request: new Request(url),
    url: new URL(url),
    pattern: `${ROUTE}/*`,
    params: splat === undefined ? {} : { '*': splat },
    context,
  };
}

async function load(args: ReturnType<typeof argsFor>) {
  const result = await loader(args);
  return {
    answer: result.data as GlossaryViewData,
    headers: new Headers(result.init?.headers),
    status: result.init?.status ?? 200,
  };
}

const entry = {
  id: 'cms',
  title: 'CMS',
  terms: ['CMS'],
  definition: '<p>from glossary_terms</p>',
  '@id': '/en/glossary/cms',
  description: '',
};

function backendAnswers() {
  request.mockImplementation(async (_method, path) => {
    const data = String(path).includes('@glossary_terms')
      ? { items: { C: [entry] } }
      : {
          items: [
            {
              term: 'CMS',
              definition: ['<a href="http://b/plone/en/x">x</a>'],
            },
          ],
        };
    return { status: 200, statusText: 'OK', headers: {}, data } as never;
  });
}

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

const expectHeaders = (h: Headers) => {
  expect(h.get('Cache-Control')).toBe('private, no-store');
  expect(h.get('Vary')).toBe('Cookie');
};

describe('the glossary route', () => {
  it.each([
    ['not logged in', undefined, null],
    ['logged in', jwt({ sub: 'admin', exp: 1 }), 'admin'],
  ])('answers a glossary for a reader who is %s', async (_, token, session) => {
    backendAnswers();
    const { answer, headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en/glossary`, {
        client: clientWith(token),
      }),
    );
    expect(status).toBe(200);
    expect(answer).toMatchObject({
      path: '/en/glossary',
      session,
      status: 'loaded',
    });
    expect(JSON.stringify(answer)).not.toContain('from glossary_terms');
    expect(JSON.stringify(answer)).not.toContain('http://b/plone');
    expectHeaders(headers);
  });

  it('answers 502 with the failed state when the backend fails', async () => {
    request.mockRejectedValue({ status: 500, data: 'Server Error' });
    const { answer, headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en/glossary`),
    );
    expect(status).toBe(502);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(answer).toEqual({
      path: '/en/glossary',
      session: null,
      status: 'failed',
    });
    expectHeaders(headers);
  });

  it('answers 502 without a client', async () => {
    const { answer, headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en/glossary`, { client: null }),
    );
    expect(status).toBe(502);
    expect(answer.status).toBe('failed');
    expect(request).not.toHaveBeenCalled();
    expectHeaders(headers);
  });

  it.each([
    ['..'],
    ['.'],
    ['en/../x'],
    ['en//x'],
    ['en/'],
    ['@users'],
    ['en/@search'],
    ['++api++/en'],
    ['en/a?b'],
    ['en/a#b'],
  ])('answers 404 for the splat %j and requests nothing', async (splat) => {
    const { headers, status } = await load(
      argsFor(`http://localhost:3000${ROUTE}/en`, { splat }),
    );
    expect(status).toBe(404);
    expect(request).not.toHaveBeenCalled();
    expectHeaders(headers);
  });

  it.each([
    [`${ROUTE}/en%2Fx`],
    [`${ROUTE}/en%252Fx`],
    [`${ROUTE}/en%3Fx`],
    [`${ROUTE}/en%23x`],
  ])('answers 404 for %s and requests nothing', async (path) => {
    const { status } = await load(argsFor(`http://localhost:3000${path}`));
    expect(status).toBe(404);
    expect(request).not.toHaveBeenCalled();
  });

  it('answers the site root without a splat', async () => {
    backendAnswers();
    const { answer, status } = await load({
      ...argsFor(`http://localhost:3000${ROUTE}`),
      params: {},
    });
    expect(status).toBe(200);
    expect(answer.path).toBe('/');
  });

  it("has the loader's headers", () => {
    const loaderHeaders = new Headers({ Vary: 'Cookie' });
    expect(
      headers({
        loaderHeaders,
        parentHeaders: new Headers(),
        actionHeaders: new Headers(),
        errorHeaders: undefined,
      }),
    ).toBe(loaderHeaders);
  });
});
