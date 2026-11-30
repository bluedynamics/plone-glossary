import {
  API_PATH,
  apiUrl,
  createPublished,
  documentWithBlocks,
  richText,
  slate,
} from '../support/fixture';

// The glossary view, the term view and the popover insert only definitions
// that the backend's output filter has passed. Two terms hold markup that the
// filter removes: an image whose error handler would set a marker on the
// window, and an unclosed textarea, which in the server's HTML would take in
// the rest of the page.

const MARKER = '__glossaryDefinitionMarker';

// The image data cannot be decoded, so the image fails without a request.
const BREEZE_DEFINITION =
  '<p>A gentle wind.</p>' +
  `<img src="data:image/png;base64,AAAA" alt="" onerror="window.${MARKER}=true">`;
const WIND_DEFINITION = '<p>Moving air.</p><textarea>';

const TEXT = 'A breeze is a kind of wind.';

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
        state: typeof win.__data,
        footers: win.document.querySelectorAll('#footer').length,
      },
      'marker, application state, footer',
    ).to.deep.equal({ marker: undefined, state: 'object', footers: 1 });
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
});
