import {
  API_PATH,
  apiRequest,
  createPublished,
  documentWithBlocks,
  richText,
  SITE_ADMIN,
  slate,
} from '../support/fixture';
import { termsRoute } from '../support/aurora';

// After an editor writes content, the tooltips show the change without a
// reload of the page. Every step navigates inside the app; the window mark
// proves that the page was never reloaded.
//
// Aurora writes in two ways. The toolbar of a public page submits a fetcher,
// after which React Router loads the page's data again without a navigation,
// and the loader of the terms counts that. The forms of the CMS UI lie
// outside the public layout, where the loader does not render: it unmounts,
// and requests the terms again when the editor comes back.

// Klima is a term of /de: it must stay plain text on this page of /en.
const OUTLOOK_TEXT =
  'The climate forecast says rain. Climate Change is slow. Das Klima.';

const DEFINITION = 'A lasting change of the climate.';
const CHANGED_DEFINITION = 'A lasting change of the climate. It lasts decades.';

// Aurora renders a paragraph of the Plate document as an element with
// data-slate-type="p", not as a <p>.
const PARAGRAPH = 'main [data-slate-type="p"]';

/** The bypass parameter of the requests of a logged-in reader. */
const BYPASS = /[?&]glossary-uncached=([^&]+)/;

/** The content of Aurora's toolbar, which it renders in a shadow root. */
const toolbar = () => cy.get('#toolbar').shadow();

/** A text block that holds only a link with `text` to `path` below the site. */
function linkBlock(path, text) {
  return {
    '@type': 'slate',
    value: [
      {
        type: 'p',
        children: [
          { text: '' },
          {
            type: 'link',
            data: { url: `${API_PATH}${path}` },
            children: [{ text }],
          },
          { text: '' },
        ],
      },
    ],
    plaintext: text,
  };
}

/**
 * /en/outlook, a page in the main navigation with terms of /en, and links to
 * the glossary and to the term Climate Change, which are not in the main
 * navigation.
 */
function createOutlook() {
  createPublished(
    '/en',
    documentWithBlocks('outlook', 'Outlook', [
      ['title', { '@type': 'title' }],
      ['text', slate(OUTLOOK_TEXT)],
      ['glossary', linkBlock('/en/glossary', 'Open the glossary')],
      [
        'definition',
        linkBlock('/en/glossary/climate-change', 'Open the definition'),
      ],
    ]),
  );
}

/** Asserts how many requests for the terms of /en the page has made so far. */
function requestsWere(count) {
  cy.get('@terms.all').then((calls) => {
    const urls = calls.map((call) => call.request.url);
    expect(
      urls,
      `requests for the terms of /en: ${urls.join(' | ')}`,
    ).to.have.length(count);
  });
}

/** Opens the outlook page once its tooltips are there, and marks the window. */
function visitOutlook() {
  cy.visit('/en/outlook');
  cy.findByRole('button', { name: 'Climate Change' }).should('exist');
  cy.markWindow();
  // The request of the page load.
  cy.wait('@terms');
}

/** Follows a link of the main navigation, inside the app. */
function navigateTo(name, pathname) {
  cy.get('#navigation').findByRole('link', { name }).click();
  cy.location('pathname').should('eq', pathname);
}

/**
 * Opens the popover of the occurrence `trigger` of the term `term`, checks
 * that it holds `text`, and closes it.
 */
function popoverHolds(trigger, term, text) {
  cy.findByRole('button', { name: trigger }).click();
  cy.findByRole('dialog', { name: term }).should('contain.text', text);
  cy.press(Cypress.Keyboard.Keys.ESC);
  cy.findByRole('dialog').should('not.exist');
}

/**
 * The field `name` of a form of the CMS UI. Aurora 1.0.0-alpha.36 has no
 * widget for rich text: it shows a rich text field, such as a term's
 * definition, as a text field, whose value is the stored object's text
 * "[object Object]". The specs type HTML into it, which the backend stores
 * as the field's HTML.
 */
const formField = (name) => cy.get(`input[name="${name}"]`);

/** Saves the form of the CMS UI with the toolbar's Save button. */
const save = () => toolbar().find('button[aria-label="Save"]').click();

describe('Terms written by an editor', () => {
  beforeEach(() => {
    createOutlook();
    cy.auroraLoginElsewhere(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.intercept('GET', termsRoute('en')).as('terms');
  });

  it('requests the terms again after a write from the toolbar', () => {
    visitOutlook();
    popoverHolds('Climate Change', 'Climate Change', DEFINITION);
    // Another tab changes the definition: the page does not ask for it.
    apiRequest('PATCH', '/en/glossary/climate-change', {
      definition: richText(`<p>${CHANGED_DEFINITION}</p>`),
    });
    popoverHolds('Climate Change', 'Climate Change', DEFINITION);
    requestsWere(1);

    // A workflow transition of the page, from the toolbar's more menu.
    toolbar().find('button[aria-label="More"]').click();
    toolbar().contains('[role="menuitem"]', 'State').click();
    toolbar().contains('[role="menuitem"]', 'Retract').click();
    cy.wait('@terms');
    apiRequest('GET', '/en/outlook/@workflow')
      .its('body.state.id')
      .should('equal', 'private');

    // The terms of the request after the write, the change of the other tab
    // included.
    popoverHolds('Climate Change', 'Climate Change', CHANGED_DEFINITION);
    cy.contains(PARAGRAPH, 'Das Klima.').should('exist');
    cy.get('main').findByRole('button', { name: 'Klima' }).should('not.exist');
    cy.windowIsMarked();
    requestsWere(2);
    // Each request of the logged-in editor bypasses caches with a value of
    // its own.
    cy.get('@terms.all').then(([first, second]) => {
      const before = first.request.url.match(BYPASS);
      const after = second.request.url.match(BYPASS);
      expect(before, first.request.url).to.not.equal(null);
      expect(after, second.request.url).to.not.equal(null);
      expect(after[1]).to.not.equal(before[1]);
    });
  });

  it('gives a term added in the add form its tooltip', () => {
    visitOutlook();
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');

    cy.findByRole('link', { name: 'Open the glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
    toolbar().find('button[aria-label="Add content"]').click();
    toolbar().contains('[role="menuitem"]', 'Term').click();
    cy.location('pathname').should('eq', '/@@add/en/glossary');
    formField('title').type('Forecast');
    formField('definition')
      .type('<p>What the weather will be.</p>')
      .should('have.value', '<p>What the weather will be.</p>');
    save();
    cy.location('pathname').should('eq', '/en/glossary/forecast');
    // The request when the editor is back in the public layout.
    cy.wait('@terms');

    navigateTo('Outlook', '/en/outlook');
    popoverHolds('forecast', 'Forecast', 'What the weather will be.');
    cy.contains(PARAGRAPH, 'Das Klima.').should('exist');
    cy.get('main').findByRole('button', { name: 'Klima' }).should('not.exist');
    cy.windowIsMarked();
    requestsWere(2);
  });

  it('shows the changed definition of a term in its popover', () => {
    visitOutlook();
    popoverHolds('Climate Change', 'Climate Change', DEFINITION);

    cy.findByRole('link', { name: 'Open the definition' }).click();
    cy.location('pathname').should('eq', '/en/glossary/climate-change');
    // The term's page has the navigation root of the outlook page.
    requestsWere(1);
    toolbar().find('a[aria-label="Edit"]').click();
    cy.location('pathname').should('eq', '/@@edit/en/glossary/climate-change');
    formField('definition')
      .should('have.value', '[object Object]')
      .clear()
      .type(`<p>${CHANGED_DEFINITION}</p>`);
    save();
    cy.location('pathname').should('eq', '/en/glossary/climate-change');
    // The request when the editor is back in the public layout.
    cy.wait('@terms');

    navigateTo('Outlook', '/en/outlook');
    popoverHolds('Climate Change', 'Climate Change', CHANGED_DEFINITION);
    cy.windowIsMarked();
    requestsWere(2);
  });
});
