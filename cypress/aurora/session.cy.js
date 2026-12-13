import {
  apiRequest,
  createPublished,
  documentWithBlocks,
  richText,
  SITE_ADMIN,
  slate,
} from '../support/fixture';
import { termsRoute } from '../support/aurora';

// Terms belong to the session they were requested in. An unpublished
// term is visible to the editor only; after the logout its trigger is gone,
// after the login it is back, and the page is never reloaded.

const TEXT = 'The climate forecast says rain.';
const MEMBER_PASSWORD = 'member-secret-1';

// Aurora renders a paragraph of the Plate document as an element with
// data-slate-type="p", not as a <p>.
const PARAGRAPH = 'main [data-slate-type="p"]';

/** The link of the page's header that leads to Aurora's login form. */
const loginLink = () =>
  cy.get('#header').findByRole('link', { name: 'Log In' });

describe('Logging out and in', () => {
  beforeEach(() => {
    // Not published: only a logged-in editor gets this term.
    apiRequest('POST', '/en/glossary', {
      '@type': 'Term',
      id: 'forecast',
      title: 'Forecast',
      definition: richText('<p>What the weather will be.</p>'),
    });
    createPublished(
      '/en',
      documentWithBlocks('outlook', 'Outlook', [
        ['title', { '@type': 'title' }],
        ['text', slate(TEXT)],
      ]),
    );
    cy.auroraLoginElsewhere(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.intercept('GET', termsRoute('en')).as('terms');
  });

  it('hides an unpublished term after the logout and shows it after the login', () => {
    cy.visit('/en/outlook');
    cy.findByRole('button', { name: 'forecast' }).should('exist');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.markWindow();

    // Aurora's logout link leads to the site root, which shows /en; a link
    // of the navigation leads back to the page.
    cy.get('#header').findByRole('link', { name: 'Log Out' }).click();
    cy.location('pathname').should('eq', '/en');
    // Logged out: the header offers the login.
    loginLink().should('exist');
    cy.get('#navigation').findByRole('link', { name: 'Outlook' }).click();
    cy.location('pathname').should('eq', '/en/outlook');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');
    cy.contains(PARAGRAPH, TEXT).should('exist');

    cy.auroraLogin(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.location('pathname').should('eq', '/en/outlook');
    loginLink().should('not.exist');
    cy.findByRole('button', { name: 'forecast' }).click();
    cy.findByRole('dialog', { name: 'Forecast' }).should(
      'contain.text',
      'What the weather will be.',
    );
    cy.windowIsMarked();
    // One request for each session: the editor, the reader, the editor.
    cy.get('@terms.all').then((calls) => {
      expect(calls, 'requests for the terms of /en').to.have.length(3);
    });
  });
});

describe('Logging in as another person in another tab', () => {
  beforeEach(() => {
    apiRequest('POST', '/en/glossary', {
      '@type': 'Term',
      id: 'forecast',
      title: 'Forecast',
      definition: richText('<p>What the weather will be.</p>'),
    });
    ['outlook', 'later'].forEach((id) => {
      createPublished(
        '/en',
        documentWithBlocks(id, id, [
          ['title', { '@type': 'title' }],
          ['text', slate(TEXT)],
        ]),
      );
    });
    // A member may not see the unpublished term.
    apiRequest('POST', '/@users', {
      username: 'member',
      email: 'member@example.org',
      password: MEMBER_PASSWORD,
    });
    cy.auroraLoginElsewhere(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.intercept('GET', termsRoute('en')).as('terms');
  });

  it('hides the terms of the first person at the next navigation in this tab', () => {
    cy.visit('/en/outlook');
    cy.findByRole('button', { name: 'forecast' }).should('exist');
    cy.markWindow();
    // Another tab logs in as the member: Aurora's login cookie changes,
    // and this tab keeps the page of the first person.
    cy.auroraLoginElsewhere('member', MEMBER_PASSWORD);
    cy.get('#navigation').findByRole('link', { name: 'later' }).click();
    cy.location('pathname').should('eq', '/en/later');
    // Both pages have the same text, and React shows the page before until
    // the new one is ready: its heading tells them apart.
    cy.findByRole('heading', { level: 1, name: 'later' }).should('exist');
    cy.contains(PARAGRAPH, TEXT).should('exist');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');
    cy.windowIsMarked();
    cy.get('@terms.all').then((calls) => {
      expect(calls, 'requests for the terms of /en').to.have.length(2);
    });
  });
});

// The route's answer depends on the login cookie, and with a login no cache
// may keep it.
describe('Caching of the terms route', () => {
  it('answers a logged-in reader privately, uncached, and varying on the cookie', () => {
    cy.auroraLoginElsewhere(SITE_ADMIN.login, SITE_ADMIN.password);
    // cy.request sends the browser's cookies.
    cy.request('/@glossary-tooltip-terms/en').then(({ body, headers }) => {
      expect(body.session).to.equal(SITE_ADMIN.login);
      expect(headers['cache-control']).to.equal('private, no-store');
      expect(headers.vary).to.match(/\bCookie\b/);
    });
  });

  it('varies the answer without a login on the cookie', () => {
    cy.request('/@glossary-tooltip-terms/en').then(({ body, headers }) => {
      expect(body.session).to.equal(null);
      expect(body.items).to.have.length.at.least(1);
      expect(headers.vary).to.match(/\bCookie\b/);
    });
  });
});
