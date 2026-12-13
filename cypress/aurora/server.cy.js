import { apiRequest, PAGE_TEXT, richText } from '../support/fixture';
import '../support/aurora';

// What the Aurora server sends, without JavaScript in the browser.

/** The document of an HTML answer. */
const parse = (html) => new DOMParser().parseFromString(html, 'text/html');

/** The texts of the package's wrappers inside `element`. */
const wrapped = (element) =>
  [...element.querySelectorAll('span.glossary-text')].map(
    (wrapper) => wrapper.textContent,
  );

describe('Server', () => {
  it('renders every text run in its wrapper, without triggers', () => {
    cy.request('/en/page').then(({ body }) => {
      const doc = parse(body);
      const title = doc.querySelector('main h1.slate-title');
      expect(wrapped(title), 'title').to.deep.equal(['Page']);
      const paragraph = [
        ...doc.querySelectorAll('main [data-slate-type="p"]'),
      ].find((element) => element.textContent === PAGE_TEXT);
      expect(paragraph, 'paragraph').to.not.equal(undefined);
      expect(wrapped(paragraph), 'paragraph').to.deep.equal([PAGE_TEXT]);
      // The terms are loaded in the browser, after hydration.
      expect(doc.querySelectorAll('.glossary-term__trigger')).to.have.length(0);
    });
  });

  it('sends no address of the backend', () => {
    // A link to a page, stored as Plone's TinyMCE writes it: the backend's
    // output filter turns it into the backend's address of the page.
    apiRequest('GET', '/en/page')
      .its('body.UID')
      .then((uid) => {
        apiRequest('PATCH', '/en/glossary/climate-change', {
          definition: richText(
            `<p>A lasting change of the <a href="resolveuid/${uid}">page</a>.</p>`,
          ),
        });
      });
    apiRequest('GET', '/en/@tooltip_terms')
      .its('body')
      .then((body) => expect(JSON.stringify(body)).to.include('55001'));

    // A page, the data of the same page for a navigation in the browser, and
    // the terms of its navigation root, whose definitions the route turns
    // into the app's addresses.
    ['/en/page', '/en/page.data', '/@glossary-tooltip-terms/en'].forEach(
      (url) => {
        cy.request(url).then(({ body }) => {
          const text = typeof body === 'string' ? body : JSON.stringify(body);
          expect(text, url).to.include('Climate Change');
          expect(text, url).to.not.include('55001');
        });
      },
    );
    cy.request('/@glossary-tooltip-terms/en')
      .its('body.items')
      .then((items) => {
        const term = items.find((item) => item.term === 'Climate Change');
        expect(term.definition).to.deep.equal([
          '<p>A lasting change of the <a href="/en/page">page</a>.</p>',
        ]);
      });
  });
});
