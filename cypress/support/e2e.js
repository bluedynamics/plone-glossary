import 'cypress-axe';
import 'cypress-file-upload';
import './commands';
import { API_PATH, apiRequest } from './fixture';

// The acceptance backend resets its database through the robot server's
// remote keywords, as Volto's own reset-fixture does. Volto's version reads
// Cypress.env(), which needs the deprecated allowCypressEnv option.
function robotKeyword(keyword) {
  return cy.request({
    method: 'POST',
    url: `${API_PATH}/RobotRemote`,
    headers: { Accept: 'text/xml', 'content-type': 'text/xml' },
    body:
      '<?xml version="1.0"?><methodCall><methodName>run_keyword</methodName>' +
      `<params><param><value><string>${keyword}</string></value></param>` +
      '<param><value><array><data><value><string>' +
      'plone.app.robotframework.testing.PLONE_ROBOT_TESTING' +
      '</string></value></data></array></value></param></params></methodCall>',
  });
}

Cypress.on('uncaught:exception', (err) => {
  // Volto's own acceptance tests ignore this browser message too.
  if (/ResizeObserver loop/.test(err.message)) {
    return false;
  }
});

/** The headers of a GET of `path` below the site, without a login. */
function headersOf(path) {
  return cy
    .request({
      url: `${API_PATH}${path}`,
      headers: { Accept: 'application/json' },
    })
    .its('headers');
}

// With GLOSSARY_CACHING (make ci-acceptance-test-caching, against the backend
// of make ci-acceptance-backend-caching-start), the site caches the glossary
// terms as collective.glossary 3.2.0 sets it up with plone.app.caching:
// caching enabled, and only the glossary ruleset mapped, so Volto's own
// requests stay uncached. Answers without a login are public and vary on
// Authorization; answers to logged-in requests are private. Set in the base
// fixture, outside a test's ZODB setup, so that every test of the run has it;
// repeated for each spec, it changes nothing. Without it, the endpoints must
// not be cached: the browser
// would keep answers without a login from one test to the next. Either check
// fails the run when the backend is not the one the run expects.
before(function () {
  if (Cypress.expose('GLOSSARY_CACHING')) {
    cy.log('Enabling the cache of the glossary terms');
    apiRequest('PATCH', '/@registry', {
      'plone.caching.interfaces.ICacheSettings.enabled': true,
      'plone.caching.interfaces.ICacheSettings.operationMapping': {
        'collective.glossary.terms': 'plone.app.caching.terseCaching',
      },
    });
    ['/@tooltip_terms', '/@glossary_terms'].forEach((endpoint) => {
      headersOf(endpoint).then((headers) => {
        expect(headers['cache-control']).to.match(
          /^max-age=10, s-maxage=300, proxy-revalidate, public$/,
        );
        expect(headers.vary).to.match(/\bAuthorization\b/);
      });
      apiRequest('GET', endpoint)
        .its('headers')
        .its('cache-control')
        .should('equal', 'max-age=0, must-revalidate, private');
    });
    headersOf('/en').should('not.have.property', 'cache-control');
  } else {
    ['/@tooltip_terms', '/@glossary_terms'].forEach((endpoint) => {
      headersOf(endpoint).should('not.have.property', 'cache-control');
    });
  }
});

beforeEach(function () {
  cy.log('Setting up API fixture');
  robotKeyword('remote_zodb_setup');
  cy.createGlossaryFixture();
});

afterEach(function () {
  cy.log('Tearing down API fixture');
  robotKeyword('remote_zodb_teardown');
});
