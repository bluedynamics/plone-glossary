import {
  API_PATH,
  apiUrl,
  createPublished,
  documentWithBlocks,
  slate,
} from '../support/fixture';

// R101: after an editor writes content, the tooltips and the glossary view
// show the change without a reload of the page. Every step navigates inside
// the app; the window marker proves that the page was never reloaded.

// Klima is a term of /de: it must stay plain text on this page of /en.
const OUTLOOK_TEXT =
  'The climate forecast says rain. Climate Change is slow. Das Klima.';

/**
 * /en/outlook, a page in the main navigation with terms of /en and a link
 * to the glossary, which is not in the main navigation.
 */
function createOutlook() {
  createPublished(
    '/en',
    documentWithBlocks('outlook', 'Outlook', [
      ['title', { '@type': 'title' }],
      ['text', slate(OUTLOOK_TEXT)],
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
}

/**
 * Counts the requests for the terms of /en as `@terms`, for the terms of
 * its glossary as `@glossaryTerms`, for the filtered definitions of its
 * glossary as `@glossaryDefinitions`, and for the terms of the site root,
 * which hold the terms of all languages, as `@siteRootTerms`.
 */
function countRequests() {
  cy.intercept('GET', apiUrl('en/@tooltip_terms')).as('terms');
  cy.intercept('GET', apiUrl('en/glossary/@glossary_terms')).as(
    'glossaryTerms',
  );
  cy.intercept('GET', apiUrl('en/glossary/@tooltip_terms')).as(
    'glossaryDefinitions',
  );
  cy.intercept({
    method: 'GET',
    url: apiUrl('@tooltip_terms'),
  }).as('siteRootTerms');
}

/** Asserts how many requests for the terms the page has made so far. */
function requestsWere(alias, count) {
  cy.get(`@${alias}.all`).then((calls) => {
    const urls = calls.map((call) => call.request.url);
    expect(urls.length, `requests ${alias}: ${urls.join(' | ')}`).to.equal(
      count,
    );
  });
}

/** Opens the outlook page once its tooltips are there, and marks the window. */
function visitOutlook() {
  cy.visit('/en/outlook');
  cy.findByRole('button', { name: 'Climate Change' }).should('exist');
  cy.markWindow();
}

/** Follows the link of the outlook page to the glossary, inside the app. */
function openGlossary() {
  cy.findByRole('link', { name: 'Open the glossary' }).click();
  cy.location('pathname').should('eq', '/en/glossary');
}

/** Follows a link of the main navigation, inside the app. */
function navigateTo(name, pathname) {
  cy.get('#navigation').findByRole('link', { name }).click();
  cy.location('pathname').should('eq', pathname);
}

/** The editable area of the rich text field `name` in an edit or add form. */
function richTextField(name) {
  return cy.get(`.field-wrapper-${name} [contenteditable="true"]`);
}

describe('Terms written by an editor', () => {
  beforeEach(() => {
    createOutlook();
    cy.loginAsAdmin();
    countRequests();
  });

  it('gives a term added in the add form its tooltip and its entry', () => {
    visitOutlook();
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');

    openGlossary();
    cy.get('main .term').should('have.length', 3);
    cy.get('#toolbar-add').click();
    cy.get('#toolbar-add-term').click();
    cy.location('pathname').should('eq', '/en/glossary/add');
    cy.get('input[name="title"]').type('Forecast');
    richTextField('definition')
      .click()
      .type('What the weather will be.')
      .should('contain.text', 'What the weather will be.');
    cy.get('#toolbar-save').click();
    cy.location('pathname').should('eq', '/en/glossary/forecast');

    cy.findByRole('link', { name: 'Back to glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
    cy.get('main .term').should('have.length', 4);
    cy.get('main').findByRole('link', { name: 'Forecast' }).should('exist');

    navigateTo('Outlook', '/en/outlook');
    cy.findByRole('button', { name: 'forecast' }).click();
    cy.findByRole('dialog', { name: 'Forecast' }).should(
      'contain.text',
      'What the weather will be.',
    );
    cy.contains('p', 'Das Klima.').should('exist');
    cy.get('main').findByRole('button', { name: 'Klima' }).should('not.exist');
    cy.windowIsMarked();
    // One request after the page load and one after the write; the glossary
    // view loaded its terms and their definitions when it was first shown
    // and after the write.
    requestsWere('terms', 2);
    requestsWere('glossaryTerms', 2);
    requestsWere('glossaryDefinitions', 2);
    // Until the new term's page has loaded, Volto keeps the answer of the
    // add form as the content, whose navigation root is not expanded: the
    // package waits instead of taking the site root (R105).
    requestsWere('siteRootTerms', 0);
  });

  it('shows the changed definition of a term in its popover', () => {
    visitOutlook();
    cy.findByRole('button', { name: 'Climate Change' }).click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should(
      'contain.text',
      'A lasting change of the climate.',
    );
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.findByRole('dialog').should('not.exist');

    openGlossary();
    cy.get('main').findByRole('link', { name: 'Climate Change' }).click();
    cy.location('pathname').should('eq', '/en/glossary/climate-change');
    cy.get('#toolbar').findByRole('link', { name: 'Edit' }).click();
    cy.location('pathname').should('eq', '/en/glossary/climate-change/edit');
    richTextField('definition')
      .should('contain.text', 'A lasting change of the climate.')
      .click()
      .type('{moveToEnd} It lasts decades.')
      .should('contain.text', 'It lasts decades.');
    cy.get('#toolbar-save').click();
    cy.location('pathname').should('eq', '/en/glossary/climate-change');
    // The answer of the reload after the write, before the popover opens:
    // the first wait takes the request of the page load.
    cy.wait(['@terms', '@terms']);

    navigateTo('Outlook', '/en/outlook');
    cy.findByRole('button', { name: 'Climate Change' }).click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should(
      'contain.text',
      'It lasts decades.',
    );
    cy.windowIsMarked();
    requestsWere('terms', 2);
  });

  it('takes the tooltip of a deleted term away', () => {
    visitOutlook();

    openGlossary();
    cy.get('#toolbar').findByRole('link', { name: 'Contents' }).click();
    cy.location('pathname').should('eq', '/en/glossary/contents');
    cy.get('tr[aria-label="/en/glossary/climate-change"]')
      .find('.dropdown-popup-trigger')
      .click();
    cy.get('.dropdown-popup').contains('Delete').click();
    cy.get('.modal.active .actions').contains('button', 'Delete').click();
    cy.get('tr[aria-label="/en/glossary/climate-change"]').should('not.exist');

    navigateTo('Outlook', '/en/outlook');
    cy.findByRole('button', { name: 'Climate' }).should('exist');
    cy.findByRole('button', { name: 'Climate Change' }).should('not.exist');
    cy.windowIsMarked();
    requestsWere('terms', 2);
  });
});
