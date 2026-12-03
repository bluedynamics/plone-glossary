import { ploneAuth } from '@plone/volto/cypress/support/constants';
import {
  API_PATH,
  apiRequest,
  apiUrl,
  createPublished,
  documentWithBlocks,
  richText,
  slate,
} from '../support/fixture';

// Terms belong to the session they were requested in. An unpublished
// term is visible to the editor only; after the logout its trigger is gone,
// after the login it is back, and the page is never reloaded.

const TEXT = 'The climate forecast says rain.';
const MEMBER_PASSWORD = 'member-secret-1';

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
    cy.loginAsAdmin();
    cy.intercept('GET', apiUrl('en/@tooltip_terms')).as('terms');
  });

  it('hides an unpublished term after the logout and shows it after the login', () => {
    cy.visit('/en/outlook');
    cy.findByRole('button', { name: 'forecast' }).should('exist');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.markWindow();

    cy.get('#toolbar-personal').click();
    cy.get('#toolbar-logout').click();
    cy.location('pathname').should('eq', '/en/outlook');
    // Logged out: the header offers the login.
    cy.get('a[aria-label="login"]').should('exist');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');
    cy.contains('p', TEXT).should('exist');

    cy.get('a[aria-label="login"]').click();
    cy.location('pathname').should('eq', '/login');
    cy.get('#login').type(ploneAuth[0]);
    cy.get('#password').type(ploneAuth[1], { log: false });
    cy.get('#login-form-submit').click();
    cy.location('pathname').should('eq', '/en/outlook');
    cy.get('a[aria-label="login"]').should('not.exist');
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
    cy.loginAsAdmin();
    cy.intercept('GET', apiUrl('en/@tooltip_terms')).as('terms');
  });

  /** A navigation inside the app, as a link makes it. */
  function navigate(path) {
    cy.window().then((win) => win.appHistory.push(path));
    cy.location('pathname').should('eq', path);
  }

  it('hides the terms of the first person at the next navigation in this tab', () => {
    cy.visit('/en/outlook');
    cy.findByRole('button', { name: 'forecast' }).should('exist');
    cy.markWindow();
    // Another tab logs in as the member: Volto's cookie changes, the store
    // of this tab keeps the first person's token.
    cy.request({
      method: 'POST',
      url: `${API_PATH}/@login`,
      headers: { Accept: 'application/json' },
      body: { login: 'member', password: MEMBER_PASSWORD },
    })
      .its('body.token')
      .then((token) => cy.setCookie('auth_token', token));
    navigate('/en/later');
    cy.contains('p', TEXT).should('exist');
    cy.findByRole('button', { name: 'climate' }).should('exist');
    cy.findByRole('button', { name: 'forecast' }).should('not.exist');
    cy.windowIsMarked();
    cy.get('@terms.all').then((calls) => {
      expect(calls, 'requests for the terms of /en').to.have.length(2);
    });
  });
});
