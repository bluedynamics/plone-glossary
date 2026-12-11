// The content every acceptance test starts with. The backend resets the
// database after each test (see e2e.js), so each test creates it anew.
//
// /en/glossary  Glossary with the terms Climate (variant Climates, definition
//               with a link), Climate Change and REST
// /de/glossar   Glossary with the term Klima
// /de/seite     Page with a German text that also holds English terms
// /en/page      Page with a text, a grid, a link to /de/seite and a demo card
// /en/quotes    Page with the quote block of the demo add-on
export const API_PATH =
  Cypress.expose('API_PATH') || 'http://127.0.0.1:55001/plone';

export const PAGE_TEXT =
  'Climate Change affects the climate. REST is not rest. The climate again.';

// English terms of /en next to the German one: they must stay plain text.
export const GERMAN_PAGE_TEXT =
  'Das Klima. The climate and REST are English terms.';

export const QUOTE_TEXT = 'Climate Change is the topic of our time.';

export const CLIMATE_DEFINITION =
  '<p>The average weather over a long time. ' +
  '<a href="https://www.example.org/">More about the weather</a></p>';

/**
 * The administrator of the robot server, the same for both apps: the value
 * of Volto's cypress/support/constants.js, which this file does not import,
 * so that the support runs against any frontend.
 */
export const SITE_ADMIN = { login: 'admin', password: 'secret' };

const auth = { user: SITE_ADMIN.login, pass: SITE_ADMIN.password };

/**
 * Matches the address of a request to the backend for `path` below the site,
 * a regular expression source such as `en/@tooltip_terms`, with or without a
 * query string: the requests for terms of a logged-in reader carry one, so
 * that no cache answers them. A glob without a trailing wildcard does not
 * match an address with a query string. The browser requests the backend
 * through Volto's ++api++ route.
 */
export function apiUrl(path) {
  return new RegExp(`/plone/(\\+\\+api\\+\\+/)?${path}(\\?|$)`);
}

/** Yields an authentication token of the site administrator. */
export function apiLogin() {
  return cy
    .request({
      method: 'POST',
      url: `${API_PATH}/@login`,
      headers: { Accept: 'application/json' },
      body: { login: SITE_ADMIN.login, password: SITE_ADMIN.password },
    })
    .its('body.token');
}

/** A request to the backend as the site administrator. */
export function apiRequest(method, path, body) {
  return cy.request({
    method,
    url: `${API_PATH}${path}`,
    headers: { Accept: 'application/json' },
    auth,
    body,
  });
}

export function slate(text) {
  return {
    '@type': 'slate',
    value: [{ type: 'p', children: [{ text }] }],
    plaintext: text,
  };
}

export function richText(html) {
  return { data: html, 'content-type': 'text/html', encoding: 'utf-8' };
}

/** Creates and publishes `data` in the folder at `path`. */
export function createPublished(path, data) {
  return apiRequest('POST', path, data).then(() =>
    apiRequest('POST', `${path}/${data.id}/@workflow/publish`),
  );
}

function term(id, title, definition, variants = []) {
  return {
    '@type': 'Term',
    id,
    title,
    variants,
    definition: richText(definition),
  };
}

export function documentWithBlocks(id, title, blocks) {
  return {
    '@type': 'Document',
    id,
    title,
    blocks: Object.fromEntries(blocks),
    blocks_layout: { items: blocks.map(([blockId]) => blockId) },
  };
}

Cypress.Commands.add('createGlossaryFixture', () => {
  createPublished('/en', {
    '@type': 'Glossary',
    id: 'glossary',
    title: 'Glossary',
  });
  createPublished(
    '/en/glossary',
    term('climate', 'Climate', CLIMATE_DEFINITION, ['Climates']),
  );
  createPublished(
    '/en/glossary',
    term(
      'climate-change',
      'Climate Change',
      '<p>A lasting change of the climate.</p>',
    ),
  );
  createPublished(
    '/en/glossary',
    term(
      'rest',
      'REST',
      '<p>Representational State Transfer, a style of web interfaces.</p>',
    ),
  );

  createPublished('/de', {
    '@type': 'Glossary',
    id: 'glossar',
    title: 'Glossar',
  });
  createPublished(
    '/de/glossar',
    term('klima', 'Klima', '<p>Das mittlere Wetter über lange Zeit.</p>'),
  );
  createPublished(
    '/de',
    documentWithBlocks('seite', 'Seite', [
      ['title', { '@type': 'title' }],
      ['text', slate(GERMAN_PAGE_TEXT)],
    ]),
  );

  createPublished(
    '/en',
    documentWithBlocks('quotes', 'Quotes', [
      ['title', { '@type': 'title' }],
      ['quote', { '@type': 'quote', quote: QUOTE_TEXT, source: 'A reader' }],
    ]),
  );

  // Created after /de/seite, so the backend stores the link by UID.
  createPublished(
    '/en',
    documentWithBlocks('page', 'Page', [
      ['title', { '@type': 'title' }],
      ['text', slate(PAGE_TEXT)],
      [
        'grid',
        {
          '@type': 'gridBlock',
          blocks: { 'grid-text': slate('climate in a grid') },
          blocks_layout: { items: ['grid-text'] },
        },
      ],
      [
        'link',
        {
          '@type': 'slate',
          value: [
            {
              type: 'p',
              children: [
                { text: '' },
                {
                  type: 'link',
                  data: { url: `${API_PATH}/de/seite` },
                  children: [{ text: 'climate link' }],
                },
                { text: '' },
              ],
            },
          ],
          plaintext: 'climate link',
        },
      ],
      [
        'card',
        {
          '@type': 'demoCard',
          title: 'Open the glossary',
          description: 'climate in a card',
          href: '/en/glossary',
        },
      ],
    ]),
  );
});
