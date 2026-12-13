import { GERMAN_PAGE_TEXT } from '../support/fixture';
import { termsRoute } from '../support/aurora';

// Aurora renders a paragraph of the Plate document as an element with
// data-slate-type="p", not as a <p>.
const PARAGRAPH = 'main [data-slate-type="p"]';

describe('Navigation root', () => {
  it('switches the terms with the navigation root', () => {
    cy.intercept('GET', termsRoute()).as('terms');
    cy.visit('/en/page');
    cy.markWindow();
    cy.findAllByRole('button', { name: 'climate' }).should(
      'have.length.at.least',
      1,
    );

    cy.findByRole('link', { name: 'climate link' }).click();
    cy.location('pathname').should('eq', '/de/seite');
    // The German terms are loaded and applied ...
    cy.findByRole('button', { name: 'Klima' }).should('exist');
    // ... and the English terms in the same text are not.
    cy.contains(PARAGRAPH, GERMAN_PAGE_TEXT).within(() => {
      cy.findAllByRole('button').should('have.length', 1);
      cy.findAllByRole('button', { name: 'climate' }).should('not.exist');
      cy.findAllByRole('button', { name: 'REST' }).should('not.exist');
      cy.get('span.glossary-term')
        .should('have.length', 1)
        .and('have.text', 'Klima');
    });
    cy.windowIsMarked();
    cy.get('@terms.all').then((calls) => {
      const urls = calls.map((call) => call.request.url);
      expect(urls).to.have.length(2);
      expect(urls[0]).to.match(termsRoute('en'));
      expect(urls[1]).to.match(termsRoute('de'));
    });
  });

  it('requests the terms once per page load, for the navigation root only', () => {
    cy.intercept('GET', termsRoute()).as('terms');
    cy.visit('/en/page');
    cy.findAllByRole('button', { name: 'Climate Change' }).should(
      'have.length',
      1,
    );
    // Give a late second request the time to show up.
    cy.wait(1500);
    cy.get('@terms.all').then((calls) => {
      const urls = calls.map((call) => call.request.url);
      expect(urls, 'requests for the terms').to.have.length(1);
      expect(urls[0]).to.match(termsRoute('en'));
      expect(urls.filter((url) => termsRoute('').test(url))).to.have.length(0);
    });
  });

  it('keeps the terms on navigation inside the navigation root', () => {
    cy.intercept('GET', termsRoute()).as('terms');
    cy.visit('/en/page');
    cy.markWindow();
    cy.findAllByRole('button', { name: 'Climate Change' }).should(
      'have.length',
      1,
    );
    cy.get('#navigation').findByRole('link', { name: 'Home' }).click();
    cy.location('pathname').should('eq', '/en');
    cy.get('#navigation').findByRole('link', { name: 'Page' }).click();
    cy.location('pathname').should('eq', '/en/page');
    cy.findAllByRole('button', { name: 'Climate Change' }).should(
      'have.length',
      1,
    );
    cy.wait(1000);
    cy.windowIsMarked();
    cy.get('@terms.all').should('have.length', 1);
  });
});

describe('Navigation root, slow answers', () => {
  it('ignores a late answer for the navigation root the reader has left', () => {
    let requested = false;
    let delayed = true;
    cy.intercept('GET', termsRoute('en'), (request) => {
      requested = true;
      if (delayed) {
        delayed = false;
        request.on('response', (response) => response.setDelay(3000));
      }
    }).as('enTerms');
    cy.visit('/en/page');
    cy.markWindow();
    // The browser asks for the /en terms after hydration, so the link is
    // handled by the router from now on.
    cy.wrap(null).should(() =>
      expect(requested, '/en requested').to.equal(true),
    );
    cy.findAllByRole('button', { name: 'climate' }).should('not.exist');

    cy.findByRole('link', { name: 'climate link' }).click();
    cy.location('pathname').should('eq', '/de/seite');
    cy.findByRole('button', { name: 'Klima' }).should('exist');
    // The answer for /en arrives now, after the German terms. Give the app
    // the time to handle it before looking (as the request-count test does).
    cy.wait('@enTerms');
    cy.wait(1500);
    cy.contains(PARAGRAPH, GERMAN_PAGE_TEXT).within(() => {
      cy.findAllByRole('button').should('have.length', 1);
      cy.findAllByRole('button', { name: 'climate' }).should('not.exist');
    });
    cy.windowIsMarked();

    // Back on the English page the terms are requested again and apply.
    // Version 1 counts four: Aurora renders neither the grid nor the card of
    // the fixture's page, two blocks that it does not know.
    cy.go('back');
    cy.location('pathname').should('eq', '/en/page');
    cy.findAllByRole('button', { name: 'climate' }).should('have.length', 2);
  });
});
