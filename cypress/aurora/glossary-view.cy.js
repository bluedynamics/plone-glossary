import {
  API_PATH,
  apiRequest,
  createPublished,
  documentWithBlocks,
  richText,
  SITE_ADMIN,
  slate,
} from '../support/fixture';
import { glossaryRoute, termsRoute } from '../support/aurora';

// The glossary view of Plone Aurora. Aurora renders the list on the server,
// with the data of its root loader, and the view requests the adapter's
// route `@glossary-terms` from the browser only after a navigation inside the
// app, after a session change, and for "Try again". Aurora asks the backend
// on its server, so Cypress sees no request to the backend: where version 1
// counts the requests to the backend, these specs count the requests for the
// page's data (`.data`) and to the adapter's routes. The term view is a
// non-goal of the study, so the parts of version 1's spec that need it, the
// axe check of `/en/glossary/climate` and "links back from a term", are left
// out.

// A PNG image of one pixel.
const PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// A viewport low enough that the letter headings start below it.
const LOW_VIEWPORT = [1280, 200];

/** The bypass parameter of the requests of a logged-in reader. */
const BYPASS = /[?&]glossary-uncached=([^&]+)/;

function letterLink(letter) {
  return cy
    .findByRole('navigation', { name: 'Glossary index' })
    .findByRole('link', { name: letter });
}

/**
 * Visits the glossary at `url` and waits for the request of the page load,
 * made after hydration: the loader's request for the tooltip terms of the
 * navigation root, the first segment of `url`. The list itself comes from
 * the server, with no request from the browser. `terms` is the number of
 * entries the list shows, `options` are those of `cy.visit`.
 *
 * Where version 1 clicks or checks right after the visit, the Aurora specs
 * wait for hydration first: Aurora's own hydration error (see the support's
 * HYDRATION_ERROR) makes React render the page anew, and a click that
 * Cypress sends meanwhile can reach the server's element after React has
 * replaced it, which follows no link.
 */
function visitHydrated(url, terms = 3, options = {}) {
  const [, navroot] = url.split(/[/#?]/);
  cy.intercept('GET', termsRoute(navroot)).as('tooltipTerms');
  cy.visit(url, options);
  cy.wait('@tooltipTerms');
  cy.get('main .term').should('have.length', terms);
}

/**
 * /en/overview, a page in the main navigation with a link to the glossary,
 * which is not in the main navigation. Aurora renders the link as a link
 * inside the app.
 */
function createOverview() {
  createPublished(
    '/en',
    documentWithBlocks('overview', 'Overview', [
      ['title', { '@type': 'title' }],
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
 * Opens the overview once it is hydrated, marks the window, and follows the
 * link to the glossary inside the app. A click before hydration would load
 * the glossary on the server and make no request of the route: the loader
 * requests the tooltip terms once the page is hydrated.
 */
function navigateToGlossary() {
  cy.intercept('GET', termsRoute('en')).as('hydrated');
  cy.visit('/en/overview');
  cy.wait('@hydrated');
  cy.markWindow();
  cy.findByRole('link', { name: 'Open the glossary' }).click();
  cy.location('pathname').should('eq', '/en/glossary');
}

describe('Glossary view', () => {
  it('delivers the glossary terms in the server HTML', () => {
    cy.request('/en/glossary')
      .its('body')
      .should('include', 'Climate Change')
      .and('include', 'glossary-letter-C')
      // Rendered markup, not only the serialized data of the loader.
      .and('match', /<h2 id="glossary-letter-C"/)
      // React Router's Link adds data-discover="true" to the anchor.
      .and(
        'match',
        /<a href="\/en\/glossary\/climate-change"[^>]*>Climate Change<\/a>/,
      )
      // The alphabet navigation is in the HTML: its links are fragment links
      // of the page, which jump to a letter without JavaScript.
      .and('include', '<a class="matched" href="#glossary-letter-C">C</a>')
      // No backend address anywhere in the page, the serialized data of the
      // loaders included. With this fixture only Aurora's own data of the
      // page can break it: no definition holds an internal link, and
      // `@glossary_terms` names the terms by paths below the site. The
      // conversion of the addresses in definitions is checked by "shows
      // internal links and images resolved in the list and the popover".
      .and('not.include', '55001');
    // Aurora renders the view's strings in the interface language that it
    // detects for the request, from the search parameter `lng`, the cookie
    // `aurora_language`, or Accept-Language, not in the glossary's language.
    // The request asks for German, which the development app supports
    // beside English.
    cy.request({ url: '/de/glossar', headers: { 'Accept-Language': 'de' } })
      .its('body')
      .should('include', 'Klima')
      // Aurora serializes the titles of a folder's children in the data of
      // the page, so "Klima" alone does not show the rendered list.
      .and('match', /<h2 id="glossary-letter-K"/)
      .and('include', 'aria-label="Glossar-Register"');
  });

  it('jumps to a letter from the alphabet navigation', () => {
    cy.viewport(...LOW_VIEWPORT);
    // Hydrated first, see visitHydrated: a click while React renders the
    // page anew after Aurora's hydration error followed no link in a run in
    // Firefox. The letter links are fragment links of the page and work
    // without JavaScript too; the server HTML case checks that they are in
    // the page's HTML.
    visitHydrated('/en/glossary');
    cy.window().then((win) => {
      cy.get('h2#glossary-letter-C').should(($heading) => {
        expect(
          $heading[0].getBoundingClientRect().top,
          'heading starts below the viewport',
        ).to.be.greaterThan(win.innerHeight);
      });
    });
    // In Aurora's layout the letter heading lies right below the alphabet
    // navigation, so the scroll that Cypress makes before a click, which
    // puts the link at the top of the viewport, would show the heading
    // without the jump. With the link at the bottom, only the jump shows it.
    letterLink('C').click({ scrollBehavior: 'bottom' });
    cy.get('h2#glossary-letter-C').isInsideViewport();
  });

  it('writes the letter to the URL and keeps the page when jumping', () => {
    cy.viewport(...LOW_VIEWPORT);
    // Only requests after the page load count below.
    visitHydrated('/en/glossary');
    cy.markWindow();
    const requests = [];
    const record = (request) => {
      requests.push(request.url);
    };
    // Aurora's own requests to the backend are not visible to Cypress: a
    // navigation would request the page's data, the view or the loader the
    // adapter's routes.
    cy.intercept({ url: /\.data(\?|$)/ }, record);
    cy.intercept({ url: termsRoute() }, record);
    cy.intercept({ url: glossaryRoute() }, record);

    letterLink('R').click();
    cy.location('hash').should('eq', '#glossary-letter-R');
    cy.focused().should('have.id', 'glossary-letter-R');
    cy.get('h2#glossary-letter-R').isInsideViewport();
    // Nothing scrolls the page back to the top afterwards.
    cy.wait(1000);
    cy.window().its('scrollY').should('be.greaterThan', 0);
    cy.get('h2#glossary-letter-R').isInsideViewport();
    // No reload, no request for the page's data or the terms.
    cy.windowIsMarked();
    cy.then(() => expect(requests, 'requests after the click').to.eql([]));
    cy.get('main .term').should('have.length', 3);

    // The same letter again: no hash change, the focus still ends on the
    // heading after the browser's fragment navigation.
    letterLink('R').click();
    cy.location('hash').should('eq', '#glossary-letter-R');
    cy.focused().should('have.id', 'glossary-letter-R');
    cy.wait(500);
    cy.focused().should('have.id', 'glossary-letter-R');
  });

  it('keeps focus and hash consistent when going Back from a letter jump', () => {
    cy.viewport(...LOW_VIEWPORT);
    visitHydrated('/en/glossary');
    letterLink('C').click();
    cy.location('hash').should('eq', '#glossary-letter-C');
    cy.focused().should('have.id', 'glossary-letter-C');
    letterLink('R').click();
    cy.location('hash').should('eq', '#glossary-letter-R');
    cy.focused().should('have.id', 'glossary-letter-R');

    cy.go('back');
    cy.location('hash').should('eq', '#glossary-letter-C');
    cy.focused().should('have.id', 'glossary-letter-C');
    cy.get('h2#glossary-letter-C').isInsideViewport();

    cy.go('forward');
    cy.location('hash').should('eq', '#glossary-letter-R');
    cy.focused().should('have.id', 'glossary-letter-R');
  });

  it('focuses the letter heading of a page loaded with its hash', () => {
    cy.viewport(...LOW_VIEWPORT);
    visitHydrated('/en/glossary#glossary-letter-C');
    cy.location('hash').should('eq', '#glossary-letter-C');
    cy.focused().should('have.id', 'glossary-letter-C');
    cy.get('h2#glossary-letter-C').isInsideViewport();
  });

  // One load requests the list and the filtered definitions. In Aurora the
  // route asks the backend for both, so one failed request of the route
  // stands for either endpoint failing; "Try again" requests the route once.
  // Aurora has no term view: the glossary is reached by a link inside the
  // app, where version 1 follows the term view's link back.
  it('keeps the focus on "Try again" and moves it to the list after a retry', () => {
    createOverview();
    cy.intercept(
      { method: 'GET', url: glossaryRoute('/en/glossary'), times: 1 },
      { statusCode: 502, body: {} },
    ).as('failed');
    cy.intercept('GET', glossaryRoute('/en/glossary')).as('glossary');
    navigateToGlossary();
    cy.wait('@failed');
    cy.findByRole('status').should(
      'contain.text',
      'The glossary terms could not be loaded.',
    );
    cy.findByRole('button', { name: 'Try again' }).focus();
    // Space: cy.press sends Enter without the activation a native button
    // needs, in Chromium and in Firefox; a real Space key press activates it.
    cy.press(Cypress.Keyboard.Keys.SPACE);
    cy.focused().should('have.id', 'glossary-letter-C');
    cy.findByRole('status').should(
      'contain.text',
      'The glossary terms have been loaded.',
    );
    cy.get('main .term').should('have.length', 3);
    // The first load and the retry, one request of the route each.
    cy.get('@glossary.all').should('have.length', 2);
    cy.windowIsMarked();
  });

  // The list and the popover both show the definition that the backend's
  // output filter passed, which resolves these addresses, and the Aurora
  // server turns the backend's addresses into the app's. Aurora has no term
  // view, so version 1's step for it is left out.
  it('shows internal links and images resolved in the list and the popover', () => {
    // An image and a link stored the way Plone's TinyMCE writes them.
    apiRequest('POST', '/en', {
      '@type': 'Image',
      id: 'chart',
      title: 'Chart',
      image: {
        data: PIXEL_PNG,
        encoding: 'base64',
        filename: 'chart.png',
        'content-type': 'image/png',
      },
    })
      .its('body.UID')
      .then((imageUid) => {
        apiRequest('GET', '/en/page')
          .its('body.UID')
          .then((uid) => {
            createPublished('/en/glossary', {
              '@type': 'Term',
              id: 'weather',
              title: 'Weather',
              definition: richText(
                `<p>See <a href="resolveuid/${uid}">the page</a>.</p>` +
                  `<p><img src="resolveuid/${imageUid}/@@images/image/preview" alt="Weather chart"></p>`,
              ),
            });
            createPublished(
              '/en',
              documentWithBlocks('forecast', 'Forecast', [
                ['title', { '@type': 'title' }],
                ['text', slate('The weather today.')],
              ]),
            );
            const href = () =>
              cy
                .findByRole('link', { name: 'the page' })
                .invoke('attr', 'href');
            /** The image's address; it must have loaded. */
            const image = () =>
              cy
                .findByRole('img', { name: 'Weather chart' })
                .should(($image) => {
                  expect($image[0].complete, 'loaded').to.equal(true);
                  expect($image[0].naturalWidth, 'width').to.be.greaterThan(0);
                })
                .invoke('attr', 'src');
            const RESOLVED_IMAGE = /^\/en\/chart\/@@images\/image-/;

            // Hydrated first, see visitHydrated.
            visitHydrated('/en/glossary', 4);
            href().should('eq', '/en/page');
            image().should('match', RESOLVED_IMAGE);
            cy.findByRole('link', { name: 'the page' }).click();
            cy.location('pathname').should('eq', '/en/page');
            cy.findByRole('heading', { level: 1, name: 'Page' }).should(
              'exist',
            );

            cy.visit('/en/forecast');
            cy.findByRole('button', { name: 'weather' }).click();
            cy.findByRole('dialog', { name: 'Weather' }).within(() => {
              href().should('eq', '/en/page');
              image().should('match', RESOLVED_IMAGE);
            });
          });
      });
  });

  // What Volto's rich text widget stores for a page picked as link target:
  // an app path. Aurora has no term view, so version 1's step for it is left
  // out.
  it("shows a link written with Volto's editor as the same app path everywhere", () => {
    const VOLTO_HTML = '<p>See <a href="/en/page">the page</a>.</p>';
    createPublished('/en/glossary', {
      '@type': 'Term',
      id: 'weather',
      title: 'Weather',
      definition: richText('<p>Draft</p>'),
    });
    // Saved as Volto's edit form saves a rich text field.
    apiRequest('PATCH', '/en/glossary/weather', {
      definition: {
        data: VOLTO_HTML,
        'content-type': 'text/html',
        encoding: 'utf8',
      },
    });
    createPublished(
      '/en',
      documentWithBlocks('forecast', 'Forecast', [
        ['title', { '@type': 'title' }],
        ['text', slate('The weather today.')],
      ]),
    );
    // The backend returns it unchanged from all three endpoints.
    apiRequest('GET', '/en/glossary/@glossary_terms')
      .its('body.items.W.0.definition')
      .should('eq', VOLTO_HTML);
    apiRequest('GET', '/en/glossary/weather')
      .its('body.definition.data')
      .should('eq', VOLTO_HTML);
    apiRequest('GET', '/en/@tooltip_terms')
      .its('body.items')
      .then((items) => {
        expect(items.find((item) => item.term === 'Weather').definition).to.eql(
          [VOLTO_HTML],
        );
      });
    const link = () => cy.findByRole('link', { name: 'the page' });

    // Hydrated first, see visitHydrated.
    visitHydrated('/en/glossary', 4);
    link().should('have.attr', 'href', '/en/page');
    // A link inside a definition is plain HTML: following it loads the page.
    cy.markWindow();
    link().click();
    cy.location('pathname').should('eq', '/en/page');
    cy.window().should((win) => {
      expect(
        win.__acceptanceMarker,
        'marker of the earlier window, gone after a full page load',
      ).to.equal(undefined);
    });

    cy.visit('/en/forecast');
    cy.findByRole('button', { name: 'weather' }).click();
    cy.findByRole('dialog', { name: 'Weather' }).within(() => {
      link().should('have.attr', 'href', '/en/page');
    });
    cy.markWindow();
    cy.findByRole('dialog', { name: 'Weather' }).within(() => {
      link().click();
    });
    cy.location('pathname').should('eq', '/en/page');
    cy.window().should((win) => {
      expect(
        win.__acceptanceMarker,
        'marker of the earlier window, gone after a full page load',
      ).to.equal(undefined);
    });
  });

  // Terms requested in a logged-in session are never shown to another
  // session, and the requests of a logged-in reader bypass caches.
  it('shows an unpublished term to the editor only', () => {
    // Not published: only a logged-in editor gets this term.
    apiRequest('POST', '/en/glossary', {
      '@type': 'Term',
      id: 'forecast',
      title: 'Forecast',
      definition: richText('<p>What the weather will be.</p>'),
    });
    createOverview();
    cy.intercept('GET', glossaryRoute('/en/glossary')).as('glossary');
    visitHydrated('/en/glossary');
    cy.get('main').findByRole('link', { name: 'Forecast' }).should('not.exist');
    cy.markWindow();

    // Aurora's login form returns to the glossary inside the app, and the
    // view requests the route for the editor's session.
    cy.auroraLogin(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.location('pathname').should('eq', '/en/glossary');
    cy.get('main .term').should('have.length', 4);
    cy.get('main').findByRole('link', { name: 'Forecast' }).should('exist');
    cy.get('@glossary.all').then((calls) => {
      const urls = calls.map((call) => call.request.url);
      expect(urls, 'requests of the route, logged in').to.have.length(1);
      expect(urls[0]).to.match(BYPASS);
    });

    // Aurora's logout link leads to the site root, which shows /en; links
    // inside the app lead back to the glossary.
    cy.get('#header').findByRole('link', { name: 'Log Out' }).click();
    cy.location('pathname').should('eq', '/en');
    cy.get('#header').findByRole('link', { name: 'Log In' }).should('exist');
    cy.get('#navigation').findByRole('link', { name: 'Overview' }).click();
    cy.location('pathname').should('eq', '/en/overview');
    cy.findByRole('link', { name: 'Open the glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
    cy.get('main .term').should('have.length', 3);
    cy.get('main').findByRole('link', { name: 'Forecast' }).should('not.exist');
    cy.windowIsMarked();
    cy.get('@glossary.all').then((calls) => {
      const urls = calls.map((call) => call.request.url);
      expect(urls, 'requests of the route').to.have.length(2);
      expect(urls[1]).to.not.match(BYPASS);
    });
  });

  it('has no accessibility violations', () => {
    createOverview();
    // Hydrated first, see visitHydrated, so that axe checks the page that
    // the client rendered, not the server's HTML before React replaced it.
    visitHydrated('/en/glossary');
    cy.injectAxe();
    cy.checkWcagAA('main');

    // In German, which the visit asks for as a browser set to German does.
    visitHydrated('/de/glossar', 1, {
      headers: { 'Accept-Language': 'de' },
    });
    cy.findByRole('navigation', { name: 'Glossar-Register' }).should('exist');
    cy.injectAxe();
    cy.checkWcagAA('main');

    // The failed state, with its status and "Try again".
    cy.intercept(
      { method: 'GET', url: glossaryRoute('/en/glossary') },
      { statusCode: 502, body: {} },
    );
    navigateToGlossary();
    cy.findByRole('status').should(
      'contain.text',
      'The glossary terms could not be loaded.',
    );
    cy.findByRole('button', { name: 'Try again' }).should('exist');
    cy.injectAxe();
    cy.checkWcagAA('main');
  });
});
