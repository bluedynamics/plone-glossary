import { PAGE_TEXT } from '../support/fixture';

// Plone Aurora renders the content that the fixture stores as Volto blocks:
// it converts the blocks into a Plate document on the server, when it
// fetches the page.

/** The document of an HTML answer. */
const parse = (html) => new DOMParser().parseFromString(html, 'text/html');

const texts = (doc, selector) =>
  [...doc.querySelectorAll(selector)].map((element) =>
    element.textContent.trim(),
  );

describe('Aurora', () => {
  it("renders the fixture's page from Volto blocks", () => {
    // The server's answer, without JavaScript in the browser.
    cy.request({ url: '/en/page', followRedirect: false }).then((response) => {
      expect(response.status).to.equal(200);
      const doc = parse(response.body);
      expect(texts(doc, 'h1')).to.deep.equal(['Page']);
      // Aurora renders a paragraph of the Plate document as an element
      // with data-slate-type="p", not as a <p>.
      expect(texts(doc, '[data-slate-type="p"]')).to.include(PAGE_TEXT);
    });
  });
});
