// The code of the guide "Replace or wrap the trigger", as the demo add-on
// has it. The development setup does not apply it: the test registers the
// wrapped trigger through the demo's test hook.

const { ENTER, ESC } = Cypress.Keyboard.Keys;

describe('The wrapped trigger of the guide', () => {
  it('keeps the keyboard use of the trigger and has no accessibility violations', () => {
    cy.visit('/en');
    cy.window().then((win) => win.__PLONE_GLOSSARY_DEMO__.markedTrigger());
    // Into the page inside the app, so the registration stays.
    cy.get('#navigation').findByRole('link', { name: 'Page' }).click();
    cy.location('pathname').should('eq', '/en/page');
    cy.findAllByRole('button', { name: 'climate' }).should('have.length', 4);
    cy.get('main .glossary-term--active').each(($occurrence) => {
      cy.wrap($occurrence)
        .find('.glossary-term__trigger + .my-glossary-marker')
        .should('have.attr', 'aria-hidden', 'true');
    });
    cy.injectAxe();
    cy.checkWcagAA('main');
    cy.tabUntil((element) => element.matches('.glossary-term__trigger'));
    cy.press(ENTER);
    cy.findByRole('dialog').should('be.visible');
    cy.focused().closest('[role="dialog"]').should('exist');
    cy.checkWcagAA({ include: [['main'], ['.glossary-popover']] });
    cy.press(ESC);
    cy.findByRole('dialog').should('not.exist');
    cy.focused().should('match', '.glossary-term__trigger');
  });
});
