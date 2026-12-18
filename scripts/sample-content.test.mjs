import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sampleContent, seed, stateOf } from './sample-content.mjs';

const API = 'http://backend.test/plone';

/** A JSON answer of the fake backend. */
const answer = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

/**
 * A backend in memory with the published language roots: it answers an object
 * at its address with its review state, `[]` for the name `glossary` where no
 * object has it, as collective.glossary's view `glossary` does, and records
 * each request that changes something. A new object is private until it is
 * published. `failOn` fails the first request that matches it, once.
 */
function fakeBackend({ failOn } = {}) {
  const objects = new Map([
    ['/en', 'published'],
    ['/de', 'published'],
  ]);
  const changes = [];
  let failed = false;
  const fetch = async (url, { method = 'GET', body } = {}) => {
    const path = url.slice(API.length);
    if (failOn && !failed && method === failOn.method && path === failOn.path) {
      failed = true;
      return answer(500, { message: 'broken' });
    }
    if (method === 'GET') {
      if (objects.has(path)) {
        return answer(200, { '@id': url, review_state: objects.get(path) });
      }
      if (path.endsWith('/glossary')) return answer(200, []);
      return answer(404, { type: 'NotFound' });
    }
    const data = body === undefined ? undefined : JSON.parse(body);
    changes.push({ method, path, data });
    const publish = path.match(/^(.*)\/@workflow\/publish$/);
    if (publish) {
      assert.ok(objects.has(publish[1]), `the object ${publish[1]} exists`);
      objects.set(publish[1], 'published');
    } else if (method === 'POST') {
      assert.ok(objects.has(path), `the folder ${path} exists`);
      objects.set(`${path}/${data.id}`, 'private');
    }
    return answer(method === 'POST' ? 201 : 204, {});
  };
  return { fetch, objects, changes };
}

describe('stateOf', () => {
  const at = (status, body) => ({
    apiPath: API,
    fetch: async () => answer(status, body),
  });

  it('is null when nothing is at the address', async () => {
    assert.equal(
      await stateOf('/en/page', at(404, { type: 'NotFound' })),
      null,
    );
  });

  it('is null when a view answers for the name', async () => {
    assert.equal(await stateOf('/en/glossary', at(200, [])), null);
  });

  it('is null when the answer is an object at another address', async () => {
    assert.equal(
      await stateOf(
        '/en/glossary',
        at(200, { '@id': `${API}/glossary`, review_state: 'published' }),
      ),
      null,
    );
  });

  it('is the review state of the object at the address', async () => {
    assert.equal(
      await stateOf(
        '/en/glossary',
        at(200, { '@id': `${API}/en/glossary`, review_state: 'private' }),
      ),
      'private',
    );
  });
});

describe('seed', () => {
  it('creates and publishes every item once, then sets the start pages', async () => {
    const backend = fakeBackend();
    const lines = [];
    await seed({
      apiPath: API,
      fetch: backend.fetch,
      log: (line) => lines.push(line),
    });

    const { items, landings } = sampleContent(API);
    const expected = items.flatMap(({ folder, data }) => [
      { method: 'POST', path: folder },
      { method: 'POST', path: `${folder}/${data.id}/@workflow/publish` },
    ]);
    expected.push(...landings.map(({ path }) => ({ method: 'PATCH', path })));
    assert.deepEqual(
      backend.changes.map(({ method, path }) => ({ method, path })),
      expected,
    );
    assert.ok(backend.objects.has('/en/glossary'));
    assert.ok(backend.objects.has('/de/glossar/klima'));
    assert.equal(
      lines.filter((line) => line.startsWith('created')).length,
      items.length,
    );
  });

  it('creates nothing on a second run and sets the start pages again', async () => {
    const backend = fakeBackend();
    await seed({ apiPath: API, fetch: backend.fetch, log: () => {} });
    backend.changes.length = 0;
    const lines = [];
    await seed({
      apiPath: API,
      fetch: backend.fetch,
      log: (line) => lines.push(line),
    });

    assert.deepEqual(
      backend.changes.map(({ method, path }) => `${method} ${path}`),
      ['PATCH /en', 'PATCH /de'],
    );
    assert.equal(
      lines.filter((line) => line.startsWith('exists')).length,
      sampleContent(API).items.length,
    );
  });

  it('publishes on the next run what a failed run created but did not publish', async () => {
    const backend = fakeBackend({
      failOn: {
        method: 'POST',
        path: '/en/glossary/climate/@workflow/publish',
      },
    });
    await assert.rejects(
      seed({ apiPath: API, fetch: backend.fetch, log: () => {} }),
      /POST \/en\/glossary\/climate\/@workflow\/publish answered 500/,
    );
    assert.equal(backend.objects.get('/en/glossary/climate'), 'private');
    backend.changes.length = 0;
    const lines = [];
    await seed({
      apiPath: API,
      fetch: backend.fetch,
      log: (line) => lines.push(line),
    });

    assert.ok(
      backend.changes.some(
        ({ method, path }) =>
          method === 'POST' &&
          path === '/en/glossary/climate/@workflow/publish',
      ),
    );
    assert.ok(lines.includes('published /en/glossary/climate'));
    assert.deepEqual(
      [...backend.objects].filter(([, state]) => state !== 'published'),
      [],
    );
  });

  it('takes an address with a trailing slash as the same backend', async () => {
    const plain = fakeBackend();
    await seed({ apiPath: API, fetch: plain.fetch, log: () => {} });
    const slashed = fakeBackend();
    await seed({ apiPath: `${API}/`, fetch: slashed.fetch, log: () => {} });

    assert.deepEqual(slashed.changes, plain.changes);
  });

  it('stops at a failed request and names it', async () => {
    const backend = fakeBackend({
      failOn: { method: 'POST', path: '/en/glossary' },
    });
    await assert.rejects(
      seed({ apiPath: API, fetch: backend.fetch, log: () => {} }),
      /POST \/en\/glossary answered 500/,
    );
    assert.ok(!backend.changes.some(({ path }) => path === '/de/glossar'));
  });
});

describe('sampleContent', () => {
  const { items, landings } = sampleContent(API);
  const languageOf = (folder) => folder.split('/')[1];

  /** Every string below `value`. */
  const strings = (value) =>
    typeof value === 'string'
      ? [value]
      : value && typeof value === 'object'
        ? Object.values(value).flatMap(strings)
        : [];

  // The case rule and the word boundaries of the core's matcher,
  // packages/plone-glossary-core/core/matcher.ts.
  it('finds each term as a whole word on a page of its language', () => {
    const pageText = {};
    for (const { folder, data } of items) {
      if (data['@type'] !== 'Document') continue;
      const blocks = Object.values(data.blocks).map(
        (block) => block.plaintext ?? '',
      );
      pageText[languageOf(folder)] = [
        pageText[languageOf(folder)],
        data.title,
        ...blocks,
      ].join('\n');
    }
    const missing = items
      .filter(({ data }) => data['@type'] === 'Term')
      .filter(
        ({ folder, data }) =>
          ![data.title, ...data.variants].some((spelling) => {
            // An all-caps term matches its exact spelling, any other folded.
            const exact =
              spelling === spelling.toUpperCase() &&
              spelling !== spelling.toLowerCase();
            const escaped = spelling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(
              `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
              exact ? 'u' : 'iu',
            ).test(pageText[languageOf(folder)]);
          }),
      )
      .map(({ data }) => data.title);
    assert.deepEqual(missing, []);
  });

  it('links only to content that it creates', () => {
    const created = new Set(
      items.map(({ folder, data }) => `${folder}/${data.id}`),
    );
    const linked = [...items, ...landings]
      .flatMap(strings)
      .flatMap((value) => [
        ...value.matchAll(/http:\/\/backend\.test\/plone(\/[\w/-]*)/g),
      ])
      .map((match) => match[1]);
    assert.ok(linked.length > 0);
    assert.deepEqual(
      linked.filter((path) => !created.has(path)),
      [],
    );
  });

  it('gives each item an id of its own in its folder', () => {
    const paths = items.map(({ folder, data }) => `${folder}/${data.id}`);
    assert.equal(new Set(paths).size, paths.length);
  });
});
