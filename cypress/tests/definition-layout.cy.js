import {
  createPublished,
  documentWithBlocks,
  richText,
  slate,
} from '../support/fixture';

// The backend's output filter lets style attributes, iframes and images of
// any size through. Where the package inserts a definition, in the
// glossary list, the term view and the popover, its container holds it:
// nothing of it covers or shifts the page around it. The content fits the
// container and never scrolls sideways; what an inline style keeps wider is
// cut off at the container's edge.

const { ENTER, ESC, TAB } = Cypress.Keyboard.Keys;

const SCROLL_KEY_CODES = { PageDown: 34 };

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
  wide: '<table style="width: 3000px"><tbody><tr><td>Start of the row</td><td nowrap style="text-align: right">End of the row, which the markup keeps on one line</td></tr></tbody></table>',
  pre: `<pre>${'compute(' + 'argument, '.repeat(40)})</pre>`,
  image:
    '<p><img src="https://www.example.org/x.png" width="5000" height="2500" alt="A large chart"></p>',
  columns:
    '<table><tbody><tr><td>One</td><td>Two</td><td>Three</td></tr></tbody></table>',
  // Its own inline style forbids it to shrink.
  stubborn:
    '<div style="min-width: 3000px; height: 2rem; background: #ccc;">Refuses to shrink</div>',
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
      (_, i) =>
        `<p>Paragraph ${i + 1} of a long definition, with more words than one line of the popover holds.</p>`,
    ).join('') + '<p>End of the long definition.</p>',
};

const TEXT =
  'Cover, shift, wide, pre, image, columns, plain, named and long are terms.';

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
 * Runs `measure` with the rules of the page's stylesheets whose selectors
 * match `pattern` switched off, and switches them on again.
 */
function withoutRules(win, pattern, measure) {
  const removed = [];
  for (const sheet of win.document.styleSheets) {
    const rules = sheet.cssRules;
    for (let index = rules.length - 1; index >= 0; index -= 1) {
      const rule = rules[index];
      if (rule.selectorText && pattern.test(rule.selectorText)) {
        removed.push([sheet, index, rule.cssText]);
        sheet.deleteRule(index);
      }
    }
  }
  try {
    return measure();
  } finally {
    removed
      .reverse()
      .forEach(([sheet, index, text]) => sheet.insertRule(text, index));
  }
}

/**
 * The boxes of the elements inside `element`, and the position of `next`,
 * relative to `origin`: a shift above `origin` does not count.
 */
function boxesOf(origin, element, next) {
  const base = origin.getBoundingClientRect();
  const format = (values) =>
    values
      .map((value) =>
        typeof value === 'number' ? (value + 0).toFixed(1) : value,
      )
      .join(' ');
  const boxes = [...element.querySelectorAll('*')].map((child) => {
    const rect = child.getBoundingClientRect();
    return format([
      child.tagName,
      rect.left - base.left,
      rect.top - base.top,
      rect.width,
      rect.height,
    ]);
  });
  if (next) {
    const rect = next.getBoundingClientRect();
    boxes.push(
      format([next.tagName, rect.left - base.left, rect.top - base.top]),
    );
  }
  return boxes;
}

// The package's rules for the definitions of the glossary view and the term
// view; before them, the package set no rule on a definition's container or
// its content there. The rules that make a definition fit name the
// popover's definitions together with those of the views.
const VIEW_RULES = /\.definition\b/;
const POPOVER_RULES = /glossary-popover__definition.*\.definition\b/;

/**
 * Asserts that the boxes of the definition's content and the position of
 * `next`, relative to `origin`, stay as they are without the package's
 * `rules`, and with the CSS properties in `inline` set on the container.
 */
function sameBoxesWithout(container, { rules, inline = {}, origin }, next) {
  cy.window().then((win) => {
    const element = container[0];
    const from = origin ?? element.parentElement;
    const held = boxesOf(from, element, next);
    const free = withoutRules(win, rules, () => {
      const before = Object.keys(inline).map((name) => [
        name,
        element.style.getPropertyValue(name),
      ]);
      Object.entries(inline).forEach(([name, value]) =>
        element.style.setProperty(name, value),
      );
      const boxes = boxesOf(from, element, next);
      before.forEach(([name, value]) => element.style.setProperty(name, value));
      return boxes;
    });
    expect(held, 'boxes with and without the rules').to.deep.equal(free);
  });
}

/**
 * Asserts that `container` does not scroll sideways and that every element
 * inside it lies within its box, from left to right.
 */
function contentInside(container) {
  container.should(($container) => {
    const element = $container[0];
    expect(element.scrollWidth, 'scroll width').to.be.at.most(
      element.clientWidth,
    );
    const box = element.getBoundingClientRect();
    element.querySelectorAll('*').forEach((child) => {
      const rect = child.getBoundingClientRect();
      expect(rect.left, `left of ${child.tagName}`).to.be.at.least(
        box.left - 1,
      );
      expect(rect.right, `right of ${child.tagName}`).to.be.at.most(
        box.right + 1,
      );
    });
  });
}

/** Asserts that no Tab stop of the page is the container of a definition. */
function noStopOnDefinitions() {
  cy.tabThroughPage().then(({ stops }) => {
    const containers = stops.filter((stop) =>
      stop.matches('.definition, .glossary-popover__definition'),
    );
    expect(
      containers.map((stop) => stop.textContent.slice(0, 40)),
      'stops on a definition',
    ).to.deep.equal([]);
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
    cy.get('main article.term').should('have.length', 13);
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

describe('Content wider than its container', () => {
  beforeEach(createTerms);

  const VIEWPORTS = [
    [1280, 900],
    [320, 568],
  ];

  it('fits its container in the list and the term view, without a scroll region', () => {
    VIEWPORTS.forEach(([width, height]) => {
      cy.viewport(width, height);
      cy.visit('/en/glossary');
      cy.get('main article.term').should('have.length', 13);
      noStopOnDefinitions();
      ['Wide', 'Pre', 'Image'].forEach((title) =>
        contentInside(listedDefinition(title)),
      );
      cy.injectAxe();
      cy.checkWcagAA('main');
      ['wide', 'pre', 'image'].forEach((id) => {
        cy.visit(`/en/glossary/${id}`);
        cy.get('main .definition').should('exist');
        noStopOnDefinitions();
        contentInside(cy.get('main .definition'));
        cy.injectAxe();
        cy.checkWcagAA('main');
      });
    });
  });

  it('fits the popover, which scrolls only up and down', () => {
    VIEWPORTS.forEach(([width, height]) => {
      cy.viewport(width, height);
      cy.visit('/en/terms');
      cy.injectAxe();
      ['wide', 'pre', 'image'].forEach((id) => {
        cy.findByRole('button', { name: id }).click();
        cy.findByRole('dialog').should('exist');
        cy.checkWcagAA('.glossary-popover');
        contentInside(cy.get('.glossary-popover'));
        cy.press(ESC);
        cy.findByRole('dialog').should('not.exist');
      });
    });
  });

  it('keeps a narrow table at its own width and cuts off what refuses to shrink', () => {
    cy.visit('/en/glossary');
    listedDefinition('Columns').then((container) => {
      cy.window().then((win) => {
        const table = container[0].querySelector('table');
        const held = table.getBoundingClientRect().width;
        const free = withoutRules(
          win,
          VIEW_RULES,
          () => table.getBoundingClientRect().width,
        );
        expect(held, 'width of the table').to.equal(free);
        expect(held, 'narrower than the container').to.be.lessThan(
          container[0].clientWidth / 2,
        );
      });
    });
    listedDefinition('Stubborn').then((container) => {
      cy.wrap(container).scrollIntoView();
      cy.wrap(container).should(($container) => {
        const element = $container[0];
        const stubborn = element.querySelector('div');
        const box = element.getBoundingClientRect();
        const rect = stubborn.getBoundingClientRect();
        expect(rect.right, 'wider than the container').to.be.greaterThan(
          box.right,
        );
        // Right of the container, the page shows through.
        const hit = element.ownerDocument.elementFromPoint(
          box.right + 4,
          rect.top + rect.height / 2,
        );
        expect(stubborn.contains(hit), 'cut off at the edge').to.equal(false);
      });
    });
    pageFits();
  });
});

describe('An ordinary definition', () => {
  beforeEach(createTerms);

  it('keeps its place and its focus outline in the list, the term view and the popover', () => {
    cy.visit('/en/glossary');
    listedDefinition('Plain').then((container) => {
      sameBoxesWithout(
        container,
        { rules: VIEW_RULES },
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
        {
          rules: VIEW_RULES,
          origin: container[0].ownerDocument.querySelector('main h1'),
        },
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
      sameBoxesWithout(
        popover,
        { rules: POPOVER_RULES, inline: { contain: 'none', overflow: 'auto' } },
        null,
      );
    });
    cy.press(TAB);
    cy.focused().should('have.text', 'More about it');
    cy.get('.glossary-popover').then(outlineInside);
  });
});

describe('A definition that begins or ends with margins of its own', () => {
  // A paragraph, a list, preformatted text and a heading, each as the first
  // and as the last child of a definition.
  // The term view shows the variants of the last one above its definition.
  const MARGINS = {
    paragraphs: '<p>First</p><p>Middle</p><p>Last</p>',
    lists: '<ul><li>First</li></ul><p>Middle</p><ul><li>Last</li></ul>',
    preformatted: '<pre>First</pre><p>Middle</p><pre>Last</pre>',
    headings: '<h4>First</h4><p>Middle</p><h4>Last</h4>',
    variants: '<ul><li>First</li></ul><p>Middle</p><pre>Last</pre>',
  };

  beforeEach(() => {
    for (const [id, html] of Object.entries(MARGINS)) {
      createPublished('/en/glossary', {
        '@type': 'Term',
        id,
        title: id[0].toUpperCase() + id.slice(1),
        variants: id === 'variants' ? ['Variant'] : [],
        definition: richText(html),
      });
    }
  });

  it('stays where it was before the package confined it, in the list and the term view', () => {
    cy.visit('/en/glossary');
    Object.keys(MARGINS).forEach((id) => {
      listedDefinition(id[0].toUpperCase() + id.slice(1)).then((container) =>
        sameBoxesWithout(
          container,
          { rules: VIEW_RULES },
          container[0].closest('article').nextElementSibling ??
            container[0].closest('.glossary-letter').nextElementSibling,
        ),
      );
    });
    Object.keys(MARGINS).forEach((id) => {
      cy.visit(`/en/glossary/${id}`);
      cy.get('main .definition').then((container) =>
        sameBoxesWithout(
          container,
          {
            rules: VIEW_RULES,
            origin: container[0].ownerDocument.querySelector('main h1'),
          },
          container[0].ownerDocument.querySelector('.glossary-back'),
        ),
      );
    });
  });
});

describe('A definition with an image named body', () => {
  beforeEach(createTerms);

  // The placement and the maximum height that react-aria gives a popover.
  const placementOf = () =>
    cy
      .get('.glossary-popover')
      .then(($popover) => [
        $popover.attr('data-placement'),
        $popover[0].style.maxHeight,
      ]);

  it('opens its popover and the next one, and the page keeps working', () => {
    cy.visit('/en/terms');
    cy.findByRole('button', { name: 'named' }).click();
    cy.findByRole('dialog', { name: 'Named' })
      .should('contain.text', 'A definition with an image.')
      .isInsideViewport();
    cy.document().its('body.tagName').should('eq', 'IMG');
    placementOf().then((named) => {
      cy.findByRole('button', { name: 'plain' }).click();
      cy.findByRole('dialog', { name: 'Plain' })
        .should('be.focused')
        .isInsideViewport();
      // The trigger of the same line, with a definition without the image:
      // the image did not take the place of the body as the bounds.
      placementOf().should('deep.equal', named);
    });
    cy.document().should((doc) => {
      const popover = doc.querySelector('.glossary-popover');
      expect(bodyOf(doc).contains(popover), 'in the body').to.equal(true);
      expect(popover.closest('img'), 'in the image').to.equal(null);
    });
    cy.contains('p', TEXT).should('exist');
  });
});

describe('A long definition in the popover', () => {
  beforeEach(createTerms);

  /** The width of the popover and its maximum width, in the same box. */
  const widthOf = (popover) => {
    const style = popover.ownerDocument.defaultView.getComputedStyle(popover);
    const sides =
      style.boxSizing === 'border-box'
        ? 0
        : ['Left', 'Right'].reduce(
            (sum, side) =>
              sum +
              parseFloat(style[`padding${side}`]) +
              parseFloat(style[`border${side}Width`]),
            0,
          );
    return {
      width: popover.getBoundingClientRect().width - sides,
      max: parseFloat(style.maxWidth),
    };
  };

  it('fills its maximum width and wraps', () => {
    cy.visit('/en/terms');
    cy.findByRole('button', { name: 'long' }).click();
    cy.findByRole('dialog', { name: 'Long' }).should('exist');
    cy.get('.glossary-popover').should(($popover) => {
      const { width, max } = widthOf($popover[0]);
      expect(width, 'width').to.be.closeTo(max, 1);
      expect($popover[0].scrollWidth, 'no sideways scrolling').to.equal(
        $popover[0].clientWidth,
      );
    });
  });

  it('keeps its width in a page scrolled sideways at 320 pixels', () => {
    cy.viewport(320, 568);
    cy.visit('/en/terms');
    cy.findByRole('button', { name: 'long' }).click();
    cy.get('.glossary-popover').then(($popover) => {
      const narrow = widthOf($popover[0]).width;
      cy.press(ESC);
      cy.findByRole('dialog').should('not.exist');
      // Volto's header makes its page wider than 320 pixels.
      cy.document().should((doc) => {
        const root = doc.documentElement;
        expect(root.scrollWidth, 'page width').to.be.greaterThan(
          root.clientWidth,
        );
      });
      cy.findByRole('button', { name: 'long' }).focus();
      cy.window().then((win) =>
        win.scrollTo(win.document.documentElement.scrollWidth, win.scrollY),
      );
      cy.window().its('scrollX').should('be.greaterThan', 0);
      // Let the scroll event pass: it would close a popover opened before it.
      cy.wait(300);
      cy.press(ENTER);
      cy.findByRole('dialog', { name: 'Long' }).should('be.focused');
      cy.get('.glossary-popover').should(($wide) => {
        const popover = $wide[0];
        const win = popover.ownerDocument.defaultView;
        const rect = popover.getBoundingClientRect();
        expect(widthOf(popover).width, 'width').to.be.closeTo(narrow, 1);
        expect(rect.left, 'left').to.be.at.least(0);
        expect(rect.right, 'right').to.be.at.most(win.innerWidth);
      });
    });
  });

  // A window of 1280 by 1024 pixels at 200 and at 400 percent zoom.
  [
    [640, 512],
    [320, 256],
  ].forEach(([width, height]) => {
    it(`stays readable with the keyboard in a viewport of ${width} by ${height}`, () => {
      cy.viewport(width, height);
      cy.visit('/en/terms');
      // Focusing the trigger can scroll the page. The browser reports that
      // scroll a few milliseconds later, and react-aria closes an open popover on
      // a scroll of the page: a key press before the report opens the
      // popover and closes it again, a documented limit. A person presses
      // later; the test waits for the report.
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
      // further: in Firefox, a further key scrolls the page, which closes the
      // popover, a documented limit.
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
