// @vitest-environment node
import { createHash } from 'node:crypto';
import { apiRequest } from '@plone/client';
import config from '@plone/registry';
import * as glossaryView from '../server/glossaryView.server';
import { jwt } from '../test-utils';
import applyServerConfig from './server';

vi.mock('@plone/client', () => ({ apiRequest: vi.fn() }));

// The session marker of the page: Aurora's root loader merges the data of
// every `rootLoaderData` utility into its own, and a utility that throws
// breaks the page.
describe('the session marker', () => {
  const returned = applyServerConfig(config);
  const { method } = config.getUtility({
    name: 'glossarySession',
    type: 'rootLoaderData',
  });
  const client = (token?: string) => ({
    config: { apiPath: 'http://b/plone', token },
  });

  it('is registered by the configuration of the server, which is returned', () => {
    expect(returned).toBe(config);
    expect(method).toEqual(expect.any(Function));
  });

  it("is the user id of the request's token", async () => {
    await expect(
      method({ cli: client(jwt({ sub: 'admin', exp: 1 })) }),
    ).resolves.toEqual({ status: 200, data: { glossarySession: 'admin' } });
  });

  it('is null without a token', async () => {
    await expect(method({ cli: client() })).resolves.toEqual({
      status: 200,
      data: { glossarySession: null },
    });
  });

  it('is a digest of a token without a user id, never the token', async () => {
    await expect(method({ cli: client('not-a-token') })).resolves.toEqual({
      status: 200,
      data: {
        glossarySession: createHash('sha256')
          .update('not-a-token')
          .digest('hex'),
      },
    });
  });

  it('is null, and does not throw, without a client', async () => {
    for (const args of [{}, { cli: null }, { cli: {} }, undefined]) {
      await expect(method(args)).resolves.toEqual({
        status: 200,
        data: { glossarySession: null },
      });
    }
  });
});

// The glossary's data in the root loader: only a document request for a
// glossary loads it, a data request of a navigation leaves it to the
// browser, and a failure gives `null`, because a throwing utility breaks
// every page.
describe('the glossary view', () => {
  const request = vi.mocked(apiRequest);
  applyServerConfig(config);
  const { method } = config.getUtility({
    name: 'glossaryView',
    type: 'rootLoaderData',
  });
  const args = (type: string, url: string, token?: string) => ({
    cli: { config: { apiPath: 'http://b/plone', token } },
    content: {
      '@type': type,
      // Aurora flattens the backend's address into the app's path, and the
      // backend's `@id` has no trailing slash, whatever the URL has.
      '@id': new URL(url).pathname
        .replace(/\.data$/, '')
        .replace(/(.)\/$/, '$1'),
    },
    request: new Request(url),
    path: new URL(url).pathname.replace(/\.data$/, ''),
    params: {},
    locale: 'en',
  });
  const none = { status: 200, data: { glossaryView: null } };

  beforeEach(() => {
    request.mockImplementation(async (_method, path) => {
      const data = String(path).includes('@glossary_terms')
        ? {
            items: {
              C: [
                {
                  id: 'cms',
                  title: 'CMS',
                  terms: ['CMS'],
                  '@id': '/en/glossary/cms',
                  description: '',
                },
              ],
            },
          }
        : { items: [] };
      return { status: 200, statusText: 'OK', headers: {}, data } as never;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    request.mockReset();
  });

  it('is registered', () => {
    expect(method).toEqual(expect.any(Function));
  });

  it.each([['Document'], ['Glossary']])(
    'is null for a %s on a data request, without a request',
    async (type) => {
      await expect(
        method(args(type, 'http://localhost:3000/en/glossary.data')),
      ).resolves.toEqual(none);
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('is null for a document, without a request', async () => {
    await expect(
      method(args('Document', 'http://localhost:3000/en/page')),
    ).resolves.toEqual(none);
    expect(request).not.toHaveBeenCalled();
  });

  it('is loaded for a glossary on a document request', async () => {
    const result = (await method(
      args('Glossary', 'http://localhost:3000/en/glossary'),
    )) as { status: number; data: { glossaryView: unknown } };
    expect(result.status).toBe(200);
    expect(result.data.glossaryView).toMatchObject({
      path: '/en/glossary',
      session: null,
      status: 'loaded',
    });
  });

  // Aurora's `path` keeps a trailing slash of the URL, the content's `@id`
  // does not. The view reads the `@id`, so the data must be keyed by it, and
  // the backend must not be asked for `//@glossary_terms`.
  it.each([
    ['/en/glossary', '/en/glossary'],
    ['/en/glossary/', '/en/glossary'],
  ])('is keyed by the content id for the URL %s', async (pathname, id) => {
    const result = (await method(
      args('Glossary', `http://localhost:3000${pathname}`),
    )) as { data: { glossaryView: { path: string } } };
    expect(result.data.glossaryView.path).toBe(id);
    expect(request.mock.calls.map(([, path]) => path).sort()).toEqual([
      `${id}/@glossary_terms`,
      `${id}/@tooltip_terms`,
    ]);
  });

  it('is keyed by the site root for a glossary there', async () => {
    const odd = args('Glossary', 'http://localhost:3000/');
    const result = (await method(odd)) as {
      data: { glossaryView: { path: string } };
    };
    expect(result.data.glossaryView.path).toBe('/');
    expect(request.mock.calls.map(([, path]) => path).sort()).toEqual([
      '/@glossary_terms',
      '/@tooltip_terms',
    ]);
  });

  it.each([
    [undefined],
    [null],
    [7],
    [''],
    ['http://b/plone/en'],
    ['/en/../x'],
    ['/@users'],
  ])('is null, and requests nothing, for the content id %j', async (id) => {
    const odd = args('Glossary', 'http://localhost:3000/en/glossary');
    (odd.content as { '@id'?: unknown })['@id'] = id;
    await expect(method(odd)).resolves.toEqual(none);
    expect(request).not.toHaveBeenCalled();
  });

  it('is null, and does not throw, when loading throws', async () => {
    vi.spyOn(glossaryView, 'loadGlossaryView').mockRejectedValue(
      new Error('boom'),
    );
    await expect(
      method(args('Glossary', 'http://localhost:3000/en/glossary')),
    ).resolves.toEqual(none);
  });

  it('is null, and does not throw, without a client or content', async () => {
    for (const odd of [{}, undefined, { content: null }]) {
      await expect(method(odd)).resolves.toEqual(none);
    }
  });
});
