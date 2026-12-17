// What the acceptance specs of the Plone Aurora app (cypress/aurora/) share:
// Aurora's own login, Aurora's markup, and the addresses of the adapter's
// routes. The specs import this file; the specs of the Volto app do not.

// Aurora renders a paragraph of the Plate document as an element with
// data-slate-type="p", not as a <p>.
export const PARAGRAPH = 'main [data-slate-type="p"]';

/** The document of an HTML answer. */
export const parse = (html) =>
  new DOMParser().parseFromString(html, 'text/html');

/**
 * React's hydration error #418, as the production build reports it
 * (minified) and as the development build does. Plone Aurora
 * 1.0.0-alpha.36 raises it on every page, without the glossary too: in the
 * development server, React names a `<link data-react-router-critical-css>`
 * in `<head>` that the client renders and the server's HTML lacks. React
 * regenerates the page on the client and goes on.
 */
export const HYDRATION_ERROR =
  /Minified React error #418\b|Hydration failed because the server rendered/;

// React reports the hydration error as an uncaught error, which fails a test.
// It is Aurora's own, so it is let through here, and only it: any other
// uncaught error still fails the test. tooltips.cy.js keeps the strict case
// that no hydration error occurs, skipped until Aurora fixes its own.
Cypress.on('uncaught:exception', (error) => {
  if (HYDRATION_ERROR.test(error.message)) {
    return false;
  }
});

/**
 * Matches the address of a request to the adapter's route of the tooltip
 * terms of `navroot`, a regular expression source of the navigation root's
 * path without its leading slash, such as `en`, `''` for the site root, and
 * of any navigation root without `navroot`. The address may end in `.data`
 * and have a query string: the requests of a logged-in reader carry one, so
 * that no cache answers them.
 */
export function termsRoute(navroot) {
  let path = '(/[^?]*)?';
  if (navroot !== undefined) path = navroot && `/${navroot}`;
  return new RegExp(`/@glossary-tooltip-terms${path}(\\.data)?(\\?|$)`);
}

/**
 * Matches the address of a request to the adapter's route of the glossary
 * view for the glossary at `path`, such as `/en/glossary`, and of any
 * glossary without `path`. The view requests the route itself, never its
 * `.data`; the address may have a query string: the requests of a logged-in
 * reader carry one, so that no cache answers them.
 */
export function glossaryRoute(path) {
  const glossary =
    path === undefined
      ? '(/[^?]*)?'
      : path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`/@glossary-terms${glossary}(\\?|$)`);
}

/**
 * Logs in through Aurora's login form in the page: it follows the login link
 * of the page's header, which names the page as the place to return to,
 * fills the form, and sends it. React Router handles the link, the form,
 * and the redirect, so the page is not reloaded.
 */
Cypress.Commands.add('auroraLogin', (login, password) => {
  cy.get('#header').findByRole('link', { name: 'Log In' }).click();
  cy.location('pathname').should('eq', '/login');
  cy.get('input[name="username"]').type(login);
  cy.get('input[name="password"]').type(password, { log: false });
  cy.findByRole('button', { name: 'Sign in' }).click();
});

/**
 * Logs in with a request to the action of Aurora's login form, as a login
 * in another tab does: the browser's login cookie changes, and the page
 * takes no part. Aurora signs its cookie, so the specs cannot set it
 * themselves.
 */
Cypress.Commands.add('auroraLoginElsewhere', (login, password) =>
  cy
    .request({
      method: 'POST',
      url: '/login',
      form: true,
      body: { username: login, password },
      followRedirect: false,
      log: false,
    })
    .its('status', { log: false })
    // The action redirects after a successful login and answers the form
    // with its error otherwise.
    .should('equal', 302),
);
