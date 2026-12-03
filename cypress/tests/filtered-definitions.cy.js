import {
  API_PATH,
  apiLogin,
  apiRequest,
  apiUrl,
  createPublished,
  documentWithBlocks,
  richText,
  slate,
} from '../support/fixture';

// The glossary view, the term view and the popover insert only definitions
// that the backend's output filter has passed. Terms hold markup that the
// filter removes: an image whose error handler would set a marker on the
// window, a script that would set another one, and an unclosed textarea,
// which in the server's HTML would take in the rest of the page.

const MARKER = '__glossaryDefinitionMarker';
const SCRIPT_MARKER = '__glossaryScriptMarker';

// The image data cannot be decoded, so the image fails without a request.
const FAILING_IMAGE = `<img src="data:image/png;base64,AAAA" alt="" onerror="window.${MARKER}=true">`;
const SCRIPT = `<script>window.${SCRIPT_MARKER}=true</script>`;
const BREEZE_DEFINITION = `<p>A gentle wind.</p>${FAILING_IMAGE}`;
const WIND_DEFINITION = '<p>Moving air.</p><textarea>';
const GALE_DEFINITION = `<p>A strong wind.</p>${FAILING_IMAGE}${SCRIPT}`;

const TEXT = 'A breeze is a kind of wind, a gale a strong one.';

/** The definitions of a term in the glossary list. */
function listedDefinition(title) {
  return cy
    .get('main article.term')
    .filter((index, article) =>
      Array.from(article.querySelectorAll('h3 a')).some(
        (link) => link.textContent === title,
      ),
    )
    .find('.definition');
}

/**
 * Asserts, once every image of `selector` has finished loading or failed,
 * that no definition set the marker and that the application's state exists
 * and its footer is on the page.
 */
function nothingRan(selector) {
  cy.get('body').should(($body) => {
    $body.find(selector).each((index, image) => {
      expect(image.complete, 'image finished').to.equal(true);
    });
  });
  cy.window().then((win) => {
    expect(
      {
        marker: win[MARKER],
        script: win[SCRIPT_MARKER],
        state: typeof win.__data,
        footers: win.document.querySelectorAll('#footer').length,
      },
      'markers, application state, footer',
    ).to.deep.equal({
      marker: undefined,
      script: undefined,
      state: 'object',
      footers: 1,
    });
  });
}

/**
 * The HTML that Volto's server sends for `path`, with the session of the
 * browser's cookies. It holds the page and its serialized state,
 * `window.__data`.
 */
function sourceOf(path) {
  return cy
    .request({ url: path, headers: { Accept: 'text/html' } })
    .its('body');
}

/**
 * Which planted markers the HTML `source` holds: the error handler's
 * attribute, the marker that the handler sets, and the script's text. The
 * serialized state escapes markup but keeps these words.
 */
function plantedIn(source) {
  return [
    /onerror/i.test(source) && 'onerror',
    source.includes(MARKER) && MARKER,
    source.includes(SCRIPT_MARKER) && SCRIPT_MARKER,
  ].filter(Boolean);
}

/**
 * Loads the glossary, the term view of Gale, and the page with its terms on
 * the server and asserts that their sources hold the filtered definition
 * and the page, and nothing of the planted markup. `token`, when given, is
 * the session the pages must have been rendered for.
 */
function sourcesHoldNothingPlanted(token) {
  const found = {};
  const pages = {
    glossary: ['/en/glossary', 'A strong wind.'],
    term: ['/en/glossary/gale', 'A strong wind.'],
    page: ['/en/weather', TEXT],
  };
  Object.entries(pages).forEach(([name, [path, content]]) => {
    sourceOf(path).then((source) => {
      expect(source, `${name}: content`).to.include(content);
      if (token) {
        expect(
          source.includes(token),
          `${name}: rendered for the session`,
        ).to.equal(true);
      }
      found[name] = plantedIn(source);
    });
  });
  cy.then(() => {
    expect(found, 'planted markers in the source of each page').to.deep.equal({
      glossary: [],
      term: [],
      page: [],
    });
  });
}

describe('Definitions with markup that the backend filters', () => {
  beforeEach(() => {
    createPublished('/en/glossary', {
      '@type': 'Term',
      id: 'breeze',
      title: 'Breeze',
      definition: richText(BREEZE_DEFINITION),
    });
    createPublished('/en/glossary', {
      '@type': 'Term',
      id: 'wind',
      title: 'Wind',
      definition: richText(WIND_DEFINITION),
    });
    createPublished(
      '/en',
      documentWithBlocks('weather', 'Weather', [
        ['title', { '@type': 'title' }],
        ['text', slate(TEXT)],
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
                    data: { url: `${API_PATH}/en/glossary` },
                    children: [{ text: 'Open the glossary' }],
                  },
                  { text: '' },
                ],
              },
            ],
            plaintext: 'Open the glossary',
          },
        ],
      ]),
    );
    // The loader requests the terms of /en once the page has started.
    cy.intercept('GET', apiUrl('en/@tooltip_terms')).as('started');
  });

  it('runs nothing of them on server-rendered pages, and the app starts', () => {
    cy.visit('/en/glossary');
    cy.get('main article.term').should('have.length', 5);
    nothingRan('main .definition img');
    listedDefinition('Breeze').should('contain.text', 'A gentle wind.');
    listedDefinition('Wind').should('have.text', 'Moving air.');
    cy.get('main .definition textarea').should('not.exist');
    // The application has started: the loader made its request, and a link
    // inside the app navigates without loading the page.
    cy.wait('@started');
    cy.markWindow();
    cy.get('main').findByRole('link', { name: 'Breeze' }).click();
    cy.location('pathname').should('eq', '/en/glossary/breeze');
    cy.windowIsMarked();

    cy.visit('/en/glossary/breeze');
    cy.get('main .definition').should('contain.text', 'A gentle wind.');
    nothingRan('main .definition img');
    cy.visit('/en/glossary/wind');
    cy.get('main .definition').should('have.text', 'Moving air.');
    nothingRan('main .definition img');

    cy.visit('/en/weather');
    cy.findByRole('button', { name: 'breeze' }).click();
    cy.findByRole('dialog', { name: 'Breeze' }).should(
      'contain.text',
      'A gentle wind.',
    );
    nothingRan('.glossary-popover img');
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.findByRole('button', { name: 'wind' }).click();
    cy.findByRole('dialog', { name: 'Wind' })
      .should('contain.text', 'Moving air.')
      .find('textarea')
      .should('not.exist');
    nothingRan('.glossary-popover img');
  });

  it('runs nothing of them after navigation inside the app', () => {
    cy.visit('/en/weather');
    cy.wait('@started');
    cy.markWindow();
    cy.findByRole('button', { name: 'breeze' }).click();
    cy.findByRole('dialog', { name: 'Breeze' }).should(
      'contain.text',
      'A gentle wind.',
    );
    nothingRan('.glossary-popover img');
    cy.press(Cypress.Keyboard.Keys.ESC);

    cy.findByRole('link', { name: 'Open the glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
    cy.get('main article.term').should('have.length', 5);
    nothingRan('main .definition img');
    listedDefinition('Breeze').should('contain.text', 'A gentle wind.');
    listedDefinition('Wind').should('have.text', 'Moving air.');
    cy.get('main .definition textarea').should('not.exist');

    cy.get('main').findByRole('link', { name: 'Wind' }).click();
    cy.location('pathname').should('eq', '/en/glossary/wind');
    cy.get('main .definition').should('have.text', 'Moving air.');
    cy.findByRole('link', { name: 'Back to glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
    cy.get('main').findByRole('link', { name: 'Breeze' }).click();
    cy.location('pathname').should('eq', '/en/glossary/breeze');
    cy.get('main .definition').should('contain.text', 'A gentle wind.');
    nothingRan('main .definition img');
    cy.windowIsMarked();
  });

  // Volto's server writes the store into every page it renders. The raw
  // definition must not reach it, neither for a private term that only a
  // logged-in reader may see, nor after publishing for everyone.
  it('holds nothing of them in the source of server-rendered pages, logged in', () => {
    apiRequest('POST', '/en/glossary', {
      '@type': 'Term',
      id: 'gale',
      title: 'Gale',
      definition: richText(GALE_DEFINITION),
    });
    apiLogin().then((token) => {
      cy.setCookie('auth_token', token);
      sourcesHoldNothingPlanted(token);
    });
  });

  it('holds nothing of them in the source of server-rendered pages after publishing', () => {
    createPublished('/en/glossary', {
      '@type': 'Term',
      id: 'gale',
      title: 'Gale',
      definition: richText(GALE_DEFINITION),
    });
    sourcesHoldNothingPlanted();
  });

  // Terms of the same title share their definitions, and the list shows
  // them as an ordered list. The backend lists the definitions of one title
  // in an order of its own, which differs from run to run, so both hold the
  // planted markup: whichever comes second holds it.
  describe('in the second of several definitions', () => {
    const PLANTED = `${FAILING_IMAGE}${SCRIPT}<textarea>`;
    const TEXTS = ['A short burst of wind.', 'A sudden rush of air.'];

    beforeEach(() => {
      ['gust', 'another-gust'].forEach((id, index) => {
        createPublished('/en/glossary', {
          '@type': 'Term',
          id,
          title: 'Gust',
          definition: richText(`<p>${TEXTS[index]}</p>${PLANTED}`),
        });
      });
    });

    /** Both entries of Gust list both definitions, filtered. */
    function listsBothDefinitions() {
      listedDefinition('Gust')
        .should('have.length', 2)
        .each((definition) => {
          cy.wrap(definition)
            .find('ol > li')
            .should('have.length', 2)
            .then((items) => {
              const texts = items.toArray().map((item) => item.textContent);
              expect(texts.sort()).to.deep.equal(TEXTS);
            });
        });
      cy.get('main .definition textarea').should('not.exist');
    }

    it('runs nothing of it on the server-rendered list', () => {
      cy.visit('/en/glossary');
      cy.get('main article.term').should('have.length', 7);
      nothingRan('main .definition img');
      listsBothDefinitions();
    });

    it('runs nothing of it in the list after navigation inside the app', () => {
      cy.visit('/en/weather');
      cy.wait('@started');
      cy.markWindow();
      cy.findByRole('link', { name: 'Open the glossary' }).click();
      cy.location('pathname').should('eq', '/en/glossary');
      cy.get('main article.term').should('have.length', 7);
      nothingRan('main .definition img');
      listsBothDefinitions();
      cy.windowIsMarked();
    });
  });
});
