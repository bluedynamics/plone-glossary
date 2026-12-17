// @vitest-environment node
import { sectionsOf } from '@bluedynamics/plone-glossary-core/core';
import { apiRequest } from '@plone/client';
import type PloneClient from '@plone/client';
import { jwt } from '../test-utils';
import { loadGlossaryView } from './glossaryView.server';
import { sessionOf } from './session.server';

vi.mock('@plone/client', () => ({ apiRequest: vi.fn() }));

const API_PATH = 'http://localhost:55001/plone';
const request = vi.mocked(apiRequest);

const clientWith = (token?: string) =>
  ({ config: { apiPath: API_PATH, token } }) as unknown as Pick<
    PloneClient,
    'config'
  >;

const entry = (id: string, title: string) => ({
  id,
  title,
  terms: [title],
  definition: '<p>from glossary_terms</p>',
  '@id': `/en/glossary/${id}`,
  description: '',
});

const glossaryTerms = {
  items: {
    C: [entry('cms', 'CMS')],
    R: [entry('rest', 'REST'), entry('react', 'React')],
  },
  items_total: 3,
  settings: {},
};

const tooltipTerms = {
  items: [
    {
      term: 'CMS',
      definition: [
        '<p><a href="http://localhost:55001/plone/en/page">page</a></p>',
      ],
    },
    {
      term: 'REST',
      definition: [
        '<img src="http://localhost:55001/plone/++api++/en/chart/@@images/image/preview" alt="">',
      ],
    },
  ],
  items_total: 2,
};

const reply = (data: unknown) =>
  ({ status: 200, statusText: 'OK', headers: {}, data }) as never;

const isTerms = (path: unknown) => String(path).includes('@glossary_terms');

/** Both endpoints answer, with the bodies `terms` and `tooltips`. */
function answer(
  terms: unknown = glossaryTerms,
  tooltips: unknown = tooltipTerms,
) {
  request.mockImplementation(async (_method, path) =>
    reply(isTerms(path) ? terms : tooltips),
  );
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  request.mockReset();
});

/** The text that the failure logged. */
const logged = () =>
  vi
    .mocked(console.error)
    .mock.calls.flat()
    .map((part) => String(part))
    .join(' ');

describe('loadGlossaryView', () => {
  it('requests both endpoints of the glossary, without a bypass parameter when not logged in', async () => {
    answer();
    const client = clientWith();
    const result = await loadGlossaryView(client, '/en/glossary', API_PATH);
    expect(request.mock.calls.map(([, path]) => path).sort()).toEqual([
      '/en/glossary/@glossary_terms',
      '/en/glossary/@tooltip_terms',
    ]);
    for (const call of request.mock.calls) {
      expect(call[0]).toBe('get');
      expect(call[2]).toEqual({ config: client.config });
    }
    expect(result).toMatchObject({
      path: '/en/glossary',
      session: null,
      status: 'loaded',
    });
  });

  it('requests the site root as a glossary', async () => {
    answer();
    await loadGlossaryView(clientWith(), '/', API_PATH);
    expect(request.mock.calls.map(([, path]) => path).sort()).toEqual([
      '/@glossary_terms',
      '/@tooltip_terms',
    ]);
  });

  it('carries a parameter of its own in every request of a login, and has its session', async () => {
    answer();
    const token = jwt({ sub: 'admin', exp: 1 });
    const first = await loadGlossaryView(
      clientWith(token),
      '/en/glossary',
      API_PATH,
    );
    const firstPaths = request.mock.calls.map(([, path]) => String(path));
    request.mockClear();
    await loadGlossaryView(clientWith(token), '/en/glossary', API_PATH);
    const secondPaths = request.mock.calls.map(([, path]) => String(path));
    for (const path of [...firstPaths, ...secondPaths]) {
      expect(path).toMatch(
        /^\/en\/glossary\/@(glossary|tooltip)_terms\?glossary-uncached=[^&=]+$/,
      );
    }
    const values = [...firstPaths, ...secondPaths].map(
      (path) => path.split('=')[1],
    );
    expect(new Set(values).size).toBe(4);
    expect(first.session).toBe(await sessionOf(token));
    expect(first.session).toBe('admin');
  });

  it('turns the backend addresses of the definitions into the app', async () => {
    answer();
    const result = await loadGlossaryView(
      clientWith(),
      '/en/glossary',
      API_PATH,
    );
    const text = JSON.stringify(result);
    expect(text).toContain('<a href=\\"/en/page\\">');
    expect(text).toContain('src=\\"/en/chart/@@images/image/preview\\"');
    expect(text).not.toContain('localhost:55001');
  });

  it('never holds the definition of the glossary terms', async () => {
    answer();
    const result = await loadGlossaryView(
      clientWith(),
      '/en/glossary',
      API_PATH,
    );
    expect(JSON.stringify(result)).not.toContain('from glossary_terms');
  });

  it('gives the groups that the list reads as the letters C and R', async () => {
    answer();
    const result = await loadGlossaryView(
      clientWith(),
      '/en/glossary',
      API_PATH,
    );
    if (result.status !== 'loaded') throw new Error('not loaded');
    expect(sectionsOf(result.groups).sections.map((s) => s.letter)).toEqual([
      'C',
      'R',
    ]);
  });

  // What the backend answers for a glossary without terms, the state of
  // every new glossary: `@glossary_terms` builds its groups in a
  // `defaultdict`, which gives an empty object.
  it('gives a loaded glossary without groups for a glossary without terms', async () => {
    answer(
      { items: {}, items_total: 0, settings: {} },
      { items: [], items_total: 0 },
    );
    const result = await loadGlossaryView(
      clientWith(),
      '/en/glossary',
      API_PATH,
    );
    expect(result).toEqual({
      path: '/en/glossary',
      session: null,
      status: 'loaded',
      groups: {},
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  describe.each(['@glossary_terms', '@tooltip_terms'])(
    'with %s',
    (endpoint) => {
      const failed = {
        path: '/en/glossary',
        session: null,
        status: 'failed',
      };

      it.each([
        [{ status: 500, data: 'Server Error' }],
        [{ status: 401, data: {} }],
        [new TypeError('fetch failed')],
      ])(
        'fails, and does not throw, when it rejects with %j',
        async (error) => {
          request.mockImplementation(async (_method, path) => {
            if (String(path).includes(endpoint)) throw error;
            return reply(isTerms(path) ? glossaryTerms : tooltipTerms);
          });
          await expect(
            loadGlossaryView(clientWith(), '/en/glossary', API_PATH),
          ).resolves.toEqual(failed);
        },
      );

      it.each([[{}], [null]])('fails when it answers %j', async (body) => {
        if (endpoint === '@glossary_terms') answer(body);
        else answer(glossaryTerms, body);
        await expect(
          loadGlossaryView(clientWith(), '/en/glossary', API_PATH),
        ).resolves.toEqual(failed);
      });
    },
  );

  it('fails with the session of the login', async () => {
    request.mockRejectedValue({ status: 401, data: {} });
    await expect(
      loadGlossaryView(
        clientWith(jwt({ sub: 'admin', exp: 1 })),
        '/en/glossary',
        API_PATH,
      ),
    ).resolves.toEqual({
      path: '/en/glossary',
      session: 'admin',
      status: 'failed',
    });
  });

  describe('logs the reason of a failure, without the token', () => {
    const token = jwt({ sub: 'admin', exp: 1 });

    it.each([
      ['a rejection with a status', { status: 401, data: {} }, '401'],
      ['a network error', new TypeError('fetch failed'), 'fetch failed'],
      [
        'an error that names the token',
        new Error(`bad token ${token}`),
        '[token]',
      ],
    ])('after %s', async (_, error, expected) => {
      request.mockRejectedValue(error);
      await loadGlossaryView(clientWith(token), '/en/glossary', API_PATH);
      expect(console.error).toHaveBeenCalledTimes(1);
      const text = logged();
      expect(text).toContain('plone-glossary');
      expect(text).toContain('/en/glossary');
      expect(text).toContain(expected);
      expect(text).not.toContain(token);
      expect(text).not.toContain(token.split('.')[1]);
    });

    it('after an answer of another shape', async () => {
      answer({}, tooltipTerms);
      await loadGlossaryView(clientWith(token), '/en/glossary', API_PATH);
      expect(console.error).toHaveBeenCalledTimes(1);
      expect(logged()).toContain('no list of items');
    });

    it('not after a success', async () => {
      answer();
      await loadGlossaryView(clientWith(token), '/en/glossary', API_PATH);
      expect(console.error).not.toHaveBeenCalled();
    });
  });
});
