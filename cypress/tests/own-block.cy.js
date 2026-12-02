import { apiUrl, PAGE_TEXT, QUOTE_TEXT } from '../support/fixture';

// The quote block of the guide "Show tooltips in your own block" and the
// card of the guide "Keep tooltips in a linked card", as the demo add-on
// renders them.

const { ENTER, ESC } = Cypress.Keyboard.Keys;

const isQuoteTrigger = (element) =>
  element.matches('.quote-block .glossary-term__trigger');

describe('A block of a project with GlossaryText', () => {
  beforeEach(() => {
    cy.visit('/en/quotes');
    cy.contains('blockquote', QUOTE_TEXT).should('exist');
    cy.get('.quote-block')
      .findByRole('button', { name: 'Climate Change' })
      .should('exist');
  });

  it('shows a trigger in the quote that opens with the keyboard', () => {
    cy.get('.quote-block figcaption').should('have.text', 'A reader');
    cy.tabUntil(isQuoteTrigger);
    cy.press(ENTER);
    cy.findByRole('dialog', { name: 'Climate Change' })
      .should('be.visible')
      .and('contain.text', 'A lasting change of the climate.');
    cy.focused().closest('[role="dialog"]').should('exist');
    cy.press(ESC);
    cy.findByRole('dialog').should('not.exist');
    cy.focused().should('match', '.quote-block .glossary-term__trigger');
  });

  it('has no accessibility violations with a closed and an open popover', () => {
    cy.injectAxe();
    cy.checkWcagAA('main');
    cy.get('.quote-block')
      .findByRole('button', { name: 'Climate Change' })
      .click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');
    cy.checkWcagAA({ include: [['main'], ['.glossary-popover']] });
  });
});

describe('Editing the quote block', () => {
  it('takes the quote from the sidebar and shows its trigger after saving', () => {
    cy.loginAsAdmin();
    cy.visit('/en/quotes');
    cy.get('.quote-block')
      .findByRole('button', { name: 'Climate Change' })
      .should('exist');
    cy.markWindow();
    cy.get('#toolbar').findByRole('link', { name: 'Edit' }).click();
    cy.location('pathname').should('eq', '/en/quotes/edit');
    // Volto's default edit component: the view, and the fields of the
    // block's blockSchema in the sidebar.
    cy.get('.block-editor-quote').click();
    cy.get('#sidebar textarea#field-quote')
      .should('have.value', QUOTE_TEXT)
      .type(' REST helps.');
    cy.get('#toolbar-save').click();
    cy.location('pathname').should('eq', '/en/quotes');
    cy.get('.quote-block')
      .findByRole('button', { name: 'REST' })
      .should('exist');
    cy.windowIsMarked();
  });
});

describe('The card of the demo add-on', () => {
  it('follows its link inside the app', () => {
    cy.visit('/en/page');
    cy.findAllByRole('button', { name: 'Climate Change' }).should(
      'have.length',
      1,
    );
    cy.markWindow();
    cy.get('.demo-card').click('bottomRight');
    cy.location('pathname').should('eq', '/en/glossary');
    cy.findByRole('heading', { level: 1, name: 'Glossary' }).should('exist');
    cy.windowIsMarked();
  });

  // A script that truncates text, such as shave, replaces the children of
  // the element it truncates. The terms arrive later and must not break the
  // page (R108); the rewritten text has no tooltips.
  it('stays intact when a script rewrites its description before the terms arrive', () => {
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    let requested = false;
    cy.intercept('GET', apiUrl('en/@tooltip_terms'), () => {
      requested = true;
      return held;
    }).as('terms');
    cy.visit('/en/page');
    // The browser asks for the terms after hydration, so the page is
    // React's from now on.
    cy.wrap(null).should(() =>
      expect(requested, 'terms requested').to.equal(true),
    );
    cy.get('.demo-card__description').then(($description) => {
      const description = $description[0];
      description.textContent = 'climate in';
      const ellipsis = description.ownerDocument.createElement('span');
      ellipsis.textContent = '…';
      description.append(ellipsis);
    });
    cy.then(() => release());
    cy.wait('@terms');

    // The terms apply to the rest of the page.
    cy.contains('p', PAGE_TEXT)
      .findByRole('button', { name: 'Climate Change' })
      .should('exist');
    cy.get('.demo-card__description')
      .should('have.text', 'climate in…')
      .find('[role="button"]')
      .should('not.exist');
    // The application still works: the card's link navigates inside it.
    cy.markWindow();
    cy.get('.demo-card').click('bottomRight');
    cy.location('pathname').should('eq', '/en/glossary');
    cy.findByRole('heading', { level: 1, name: 'Glossary' }).should('exist');
    cy.windowIsMarked();
  });
});
