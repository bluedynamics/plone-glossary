// The code of the guides "Replace or wrap the trigger" and "Style the
// tooltips", as the demo add-on has it. The development setup applies
// neither: the test registers the wrapped trigger through the demo's test
// hook, and puts the demo's theme into the page.

const { ENTER, ESC } = Cypress.Keyboard.Keys;

// The stylesheet of the guide, read from the demo add-on in volto/demo,
// beside the folder cypress/: Cypress runs from volto/core/packages/volto.
const THEME = Cypress.spec.absolute.replace(
  /cypress\/tests\/[^/]+$/,
  'volto/demo/src/glossary-theme.css',
);

// In Chromium and Electron, the DevTools protocol switches the page to the
// dark color scheme, so the theme's own media query applies. Cypress has no
// such switch for Firefox: there the test replaces the media query by `all`.
const EMULATES_COLOR_SCHEME = Cypress.browser.family === 'chromium';

function emulateDarkScheme(dark) {
  return Cypress.automation('remote:debugger:protocol', {
    command: 'Emulation.setEmulatedMedia',
    params: {
      media: '',
      features: dark ? [{ name: 'prefers-color-scheme', value: 'dark' }] : [],
    },
  });
}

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

describe('The dark theme of the guide', () => {
  afterEach(() => {
    if (EMULATES_COLOR_SCHEME) {
      cy.then(() => emulateDarkScheme(false));
    }
  });

  it('overrides the package before its stylesheet and keeps the contrast', () => {
    cy.visit('/en/page');
    cy.findAllByRole('button', { name: 'climate' }).should('have.length', 4);
    if (EMULATES_COLOR_SCHEME) {
      cy.then(() => emulateDarkScheme(true));
      cy.window()
        .invoke('matchMedia', '(prefers-color-scheme: dark)')
        .its('matches')
        .should('equal', true);
    }
    // The stylesheet, put before every other stylesheet: the selectors that
    // start with :root must win all the same.
    cy.readFile(THEME).then((css) => {
      cy.document().then((doc) => {
        const style = doc.createElement('style');
        style.textContent = EMULATES_COLOR_SCHEME
          ? css
          : css.replace('@media (prefers-color-scheme: dark)', '@media all');
        doc.head.prepend(style);
      });
    });
    cy.get('main')
      .findAllByRole('button', { name: 'climate' })
      .first()
      .should(($trigger) => {
        const style = getComputedStyle($trigger[0]);
        expect(style.textDecorationColor).to.equal(style.color);
      })
      .click();
    cy.findByRole('dialog', { name: 'Climate' }).should('be.visible');
    cy.get('.glossary-popover').should(($popover) => {
      const style = getComputedStyle($popover[0]);
      expect(style.backgroundColor).to.equal('rgb(30, 30, 30)');
      expect(style.color).to.equal('rgb(236, 236, 236)');
      expect(style.borderTopColor).to.equal('rgb(143, 143, 143)');
      const link = getComputedStyle($popover[0].querySelector('a'));
      expect(link.color).to.equal('rgb(158, 203, 255)');
    });
    cy.injectAxe();
    cy.checkWcagAA('.glossary-popover');
  });
});
