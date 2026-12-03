import {
  createPublished,
  documentWithBlocks,
  richText,
  slate,
} from '../support/fixture';

// The backend's output filter lets style attributes, iframes and images of
// any size through. Where the package inserts a definition, in the
// glossary list, the term view and the popover, its container holds it:
// nothing of it covers or shifts the page around it.

const { ENTER, ESC, TAB } = Cypress.Keyboard.Keys;

const SCROLL_KEY_CODES = { ArrowRight: 39, PageDown: 34 };

/**
 * Presses a key that scrolls. In Chromium, `cy.press` sends no virtual key
 * code, and the browser does not scroll for such a key; there the key goes
 * through the DevTools protocol, as a real key press arrives.
 */
function pressScrollKey(key) {
  if (Cypress.browser.family !== 'chromium') return cy.press(key);
  const send = (type) =>
    Cypress.automation('remote:debugger:protocol', {
      command: 'Input.dispatchKeyEvent',
      params: {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: SCROLL_KEY_CODES[key],
      },
    });
  return cy.then(() => send('rawKeyDown')).then(() => send('keyUp'));
}

const DEFINITIONS = {
  // Would cover the whole viewport, above everything.
  cover:
    '<p style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 2147483647; background: #c00; margin: 0;">Covers the page</p>',
  // Would reach far above and left of its place, above everything.
  shift:
    '<p style="position: relative; z-index: 2147483647; margin: -100vh 0 0 -100vw; width: 300vw; height: 200vh; background: #00c;">Covers from above</p>',
  wide: '<table style="width: 3000px"><tbody><tr><td>Start of the row</td><td style="text-align: right">End of the row</td></tr></tbody></table>',
  plain:
    '<p>The usual weather of a place. <a href="https://www.example.org/">More about it</a></p>' +
    '<ul><li>Warm summers</li><li>Cold winters</li></ul>' +
    '<p><img src="https://www.example.org/x.png" width="40" height="20" alt="A chart"></p>',
  // Browsers expose an image on the document under its name.
  named:
    '<p>A definition with an image.</p><img src="https://www.example.org/x.png" name="body" alt="">',
  long:
    Array.from(
      { length: 30 },
      (_, i) => `<p>Paragraph ${i + 1} of a long definition.</p>`,
    ).join('') + '<p>End of the long definition.</p>',
};

const TEXT = 'Cover, shift, wide, plain, named and long are terms.';

function createTerms() {
  for (const [id, html] of Object.entries(DEFINITIONS)) {
    createPublished('/en/glossary', {
      '@type': 'Term',
      id,
      title: id[0].toUpperCase() + id.slice(1),
      definition: richText(html),
    });
  }
  createPublished(
    '/en',
    documentWithBlocks('terms', 'Terms', [
      ['title', { '@type': 'title' }],
      ['text', slate(TEXT)],
    ]),
  );
}

/** The real body: an image named `body` replaces `document.body`. */
const bodyOf = (doc) => Reflect.get(Document.prototype, 'body', doc);

/**
 * Asserts that each element of `selector` is the element under the pointer
 * at its own center, so that a click there reaches it.
 */
function underPointer(selector) {
  cy.get(selector).each(($element) => {
    cy.wrap($element).scrollIntoView();
    cy.wrap($element).should(($el) => {
      const element = $el[0];
      const rect = element.getBoundingClientRect();
      const hit = element.ownerDocument.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      expect(
        element.contains(hit),
        `${selector} under the pointer, not ${hit?.outerHTML.slice(0, 60)}`,
      ).to.equal(true);
    });
  });
}

/** Asserts that the page does not scroll sideways. */
function pageFits() {
  cy.document().should((doc) => {
    const root = doc.documentElement;
    expect(root.scrollWidth, 'page width').to.be.at.most(root.clientWidth);
  });
}

/** The container of a term's definition in the glossary list. */
function listedDefinition(title) {
  return cy
    .get('main article.term')
    .filter((index, article) =>
      Array.from(article.querySelectorAll('h3 a')).some(
        (link) => link.textContent === title,
      ),
    )
    .find('.definition');
}

/**
 * Asserts that the boxes of the definition's content and of `next` stay
 * where they are when the container's confinement, the CSS properties in
 * `off`, is switched off.
 */
function sameBoxesWithout(container, off, next) {
  cy.window().then((win) => {
    const element = container[0];
    const boxes = () =>
      [...element.querySelectorAll('*'), ...(next ? [next] : [])].map(
        (child) => {
          const rect = child.getBoundingClientRect();
          return [
            child.tagName,
            rect.left,
            rect.top + win.scrollY,
            rect.width,
            rect.height,
          ]
            .map((value) =>
              typeof value === 'number' ? value.toFixed(1) : value,
            )
            .join(' ');
        },
      );
    const held = boxes();
    const before = Object.keys(off).map((name) => [
      name,
      element.style.getPropertyValue(name),
    ]);
    Object.entries(off).forEach(([name, value]) =>
      element.style.setProperty(name, value),
    );
    const free = boxes();
    before.forEach(([name, value]) => element.style.setProperty(name, value));
    expect(held, 'boxes with and without the confinement').to.deep.equal(free);
  });
}

/** Asserts that the focus outline of the focused element lies inside `container`. */
function outlineInside(container) {
  cy.focused().should(($focused) => {
    const focused = $focused[0];
    const win = focused.ownerDocument.defaultView;
    const style = win.getComputedStyle(focused);
    const shadow = Math.max(
      0,
      ...(style.boxShadow.match(/-?[\d.]+px/g) ?? []).map(parseFloat),
    );
    const extent = Math.max(
      parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth),
      shadow,
    );
    expect(extent, 'the outline has a size').to.be.greaterThan(0);
    const rect = focused.getBoundingClientRect();
    const box = container[0].getBoundingClientRect();
    expect(rect.left - extent, 'left').to.be.at.least(box.left);
    expect(rect.top - extent, 'top').to.be.at.least(box.top);
    expect(rect.right + extent, 'right').to.be.at.most(box.right);
    expect(rect.bottom + extent, 'bottom').to.be.at.most(box.bottom);
  });
}

/** Asserts that `element` lies inside the visible part of `container`. */
function visibleIn(element, container) {
  const rect = element.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  expect(rect.left, 'left').to.be.at.least(box.left - 1);
  expect(rect.right, 'right').to.be.at.most(box.right + 1);
  expect(rect.top, 'top').to.be.at.least(box.top - 1);
  expect(rect.bottom, 'bottom').to.be.at.most(box.bottom + 1);
}

describe('Definitions that would cover the page', () => {
  beforeEach(createTerms);

  it('stay inside their containers in the glossary list', () => {
    cy.visit('/en/glossary');
    cy.get('main article.term').should('have.length', 9);
    underPointer('.logo a');
    underPointer('.glossary-alphabet a');
    underPointer('main article.term h3 a');
    underPointer('#footer a');
    pageFits();
    // The letter navigation still works.
    cy.get('.glossary-alphabet').findByRole('link', { name: 'W' }).click();
    cy.location('hash').should('eq', '#glossary-letter-W');
    cy.focused().should('have.id', 'glossary-letter-W');
  });

  it('stay inside their containers in the term view', () => {
    ['cover', 'shift', 'wide'].forEach((id) => {
      cy.visit(`/en/glossary/${id}`);
      cy.get('main .definition').should('exist');
      underPointer('.logo a');
      underPointer('.glossary-back');
      underPointer('#footer a');
      pageFits();
    });
    cy.findByRole('link', { name: 'Back to glossary' }).click();
    cy.location('pathname').should('eq', '/en/glossary');
  });

  it('stay inside the popover, which closes with Escape and with a press outside', () => {
    cy.visit('/en/terms');
    ['cover', 'shift'].forEach((id) => {
      cy.findByRole('button', { name: new RegExp(`^${id}$`, 'i') }).click();
      cy.findByRole('dialog').should('exist');
      underPointer('.logo a');
      underPointer('#footer a');
      underPointer('.glossary-term__trigger');
      pageFits();
      cy.press(ESC);
      cy.findByRole('dialog').should('not.exist');
      cy.focused().should('have.text', id === 'cover' ? 'Cover' : id);
      cy.findByRole('button', { name: new RegExp(`^${id}$`, 'i') }).click();
      cy.findByRole('dialog').should('exist');
      cy.findByRole('heading', { level: 1, name: 'Terms' }).click();
      cy.findByRole('dialog').should('not.exist');
    });
  });
});

describe('A wide table in a definition', () => {
  beforeEach(createTerms);

  it('scrolls inside its container with the keyboard, in the list and the term view', () => {
    // `container` yields the container afresh for every assertion.
    const scrollsWithKeys = (container) => {
      container().should(($container) => {
        expect($container[0].scrollWidth).to.be.greaterThan(
          $container[0].clientWidth,
        );
        expect($container[0].scrollLeft).to.equal(0);
      });
      cy.focused().then(($focused) =>
        container().should(($container) =>
          expect($container[0], 'the container has the focus').to.equal(
            $focused[0],
          ),
        ),
      );
      pressScrollKey('ArrowRight');
      pressScrollKey('ArrowRight');
      container().should(($container) => {
        expect($container[0].scrollLeft, 'scrolled').to.be.greaterThan(0);
      });
      pageFits();
    };
    cy.visit('/en/glossary');
    pageFits();
    cy.get('main').findByRole('link', { name: 'Wide' }).focus();
    cy.press(TAB);
    scrollsWithKeys(() => listedDefinition('Wide'));

    cy.visit('/en/glossary/wide');
    pageFits();
    cy.findByRole('heading', { level: 1, name: 'Wide' })
      .invoke('attr', 'tabindex', '-1')
      .focus();
    cy.press(TAB);
    scrollsWithKeys(() => cy.get('main .definition'));
  });
});

describe('An ordinary definition', () => {
  beforeEach(createTerms);

  const OFF = {
    contain: 'none',
    overflow: 'visible',
    padding: '0',
    margin: '0',
  };

  it('keeps its place and its focus outline in the list, the term view and the popover', () => {
    cy.visit('/en/glossary');
    listedDefinition('Plain').then((container) => {
      sameBoxesWithout(
        container,
        OFF,
        container[0].closest('article').nextElementSibling ??
          container[0].closest('.glossary-letter').nextElementSibling,
      );
    });
    cy.get('main').findByRole('link', { name: 'Plain' }).focus();
    cy.press(TAB);
    cy.focused().should('have.text', 'More about it');
    listedDefinition('Plain').then(outlineInside);

    cy.visit('/en/glossary/plain');
    cy.get('main .definition').then((container) => {
      sameBoxesWithout(
        container,
        OFF,
        container[0].ownerDocument.querySelector('.glossary-back'),
      );
    });
    cy.findByRole('link', { name: 'More about it' }).focus();
    cy.get('main .definition').then(outlineInside);

    cy.visit('/en/terms');
    cy.findByRole('button', { name: 'plain' }).focus();
    cy.press(ENTER);
    cy.findByRole('dialog').should('be.focused');
    cy.get('.glossary-popover').then((popover) => {
      sameBoxesWithout(popover, { contain: 'none' }, null);
    });
    cy.press(TAB);
    cy.focused().should('have.text', 'More about it');
    cy.get('.glossary-popover').then(outlineInside);
  });
});

describe('A definition with an image named body', () => {
  beforeEach(createTerms);

  it('opens its popover and the next one, and the page keeps working', () => {
    cy.visit('/en/terms');
    cy.findByRole('button', { name: 'named' }).click();
    cy.findByRole('dialog', { name: 'Named' })
      .should('contain.text', 'A definition with an image.')
      .isInsideViewport();
    cy.document().its('body.tagName').should('eq', 'IMG');
    cy.findByRole('button', { name: 'plain' }).click();
    cy.findByRole('dialog', { name: 'Plain' })
      .should('be.focused')
      .isInsideViewport();
    cy.document().should((doc) => {
      const popover = doc.querySelector('.glossary-popover');
      expect(bodyOf(doc).contains(popover), 'in the body').to.equal(true);
      expect(popover.closest('img'), 'in the image').to.equal(null);
    });
    cy.contains('p', TEXT).should('exist');
  });

  it('moves the focus to the letter of a page loaded with its hash', () => {
    cy.visit('/en/glossary#glossary-letter-W');
    cy.document().its('body.tagName').should('eq', 'IMG');
    cy.focused().should('have.id', 'glossary-letter-W');
  });
});

describe('A long definition in the popover', () => {
  beforeEach(createTerms);

  // A window of 1280 by 1024 pixels at 200 and at 400 percent zoom.
  [
    [640, 512],
    [320, 256],
  ].forEach(([width, height]) => {
    it(`stays readable with the keyboard in a viewport of ${width} by ${height}`, () => {
      cy.viewport(width, height);
      cy.visit('/en/terms');
      // Focusing the trigger can scroll the page, and a scroll of the page
      // closes an open popover: let the scrolling end before the key press.
      cy.findByRole('button', { name: 'long' }).focus();
      cy.wait(300);
      cy.press(ENTER);
      cy.findByRole('dialog', { name: 'Long' }).should('be.focused');
      // Inside the window; a page scrollbar may overlap its edge.
      cy.get('.glossary-popover').should(($popover) => {
        const popover = $popover[0];
        const win = popover.ownerDocument.defaultView;
        const rect = popover.getBoundingClientRect();
        expect(rect.left, 'left').to.be.at.least(0);
        expect(rect.top, 'top').to.be.at.least(0);
        expect(rect.right, 'right').to.be.at.most(win.innerWidth);
        expect(rect.bottom, 'bottom').to.be.at.most(win.innerHeight);
        expect(popover.scrollWidth, 'no sideways scrolling').to.equal(
          popover.clientWidth,
        );
        expect(popover.scrollHeight).to.be.greaterThan(popover.clientHeight);
      });
      // Page down until the end of the definition is in view, and no
      // further: a key that the popover can no longer use may scroll the
      // page, which closes the popover.
      const lastParagraphVisible = (popover) => {
        const rect = [...popover.querySelectorAll('p')]
          .at(-1)
          .getBoundingClientRect();
        const box = popover.getBoundingClientRect();
        return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
      };
      const pageDown = (remaining) => {
        cy.get('.glossary-popover').then(($popover) => {
          if (lastParagraphVisible($popover[0])) return;
          expect(remaining, 'presses left').to.be.greaterThan(0);
          pressScrollKey('PageDown');
          // Firefox and Chromium scroll smoothly.
          cy.wait(300);
          pageDown(remaining - 1);
        });
      };
      pageDown(40);
      cy.get('.glossary-popover').should(($popover) => {
        visibleIn([...$popover[0].querySelectorAll('p')].at(-1), $popover[0]);
        expect($popover[0].scrollTop, 'scrolled').to.be.greaterThan(0);
      });
      cy.press(ESC);
      cy.findByRole('dialog').should('not.exist');
      cy.focused().should('have.text', 'long');
    });
  });
});
