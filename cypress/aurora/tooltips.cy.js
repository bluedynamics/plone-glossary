import {
  apiRequest,
  createPublished,
  documentWithBlocks,
  PAGE_TEXT,
  richText,
  SITE_ADMIN,
  slate,
} from '../support/fixture';
import { HYDRATION_ERROR, termsRoute } from '../support/aurora';

// Aurora renders a paragraph of the Plate document as an element with
// data-slate-type="p", not as a <p>.
const PARAGRAPH = 'main [data-slate-type="p"]';

// Occurrences become buttons once the terms of the navigation root are loaded.
function waitForTooltips() {
  cy.findAllByRole('button', { name: 'Climate Change' }).should(
    'have.length',
    1,
  );
}

/** The content of Aurora's toolbar, which it renders in a shadow root. */
const toolbar = () => cy.get('#toolbar').shadow();

describe('Tooltips', () => {
  beforeEach(() => {
    cy.visit('/en/page');
    waitForTooltips();
  });

  it('shows a tooltip for a term in Plate text', () => {
    cy.findAllByRole('button', { name: 'Climate Change' }).first().click();
    cy.findByRole('dialog', { name: 'Climate Change' })
      .should('be.visible')
      .and('contain.text', 'A lasting change of the climate.');
  });

  it('prefers the longer term and keeps uppercase terms exact', () => {
    cy.findAllByRole('button', { name: 'Climate Change' }).should(
      'have.length',
      1,
    );
    // "Climate" alone would match inside "Climate Change".
    cy.findAllByRole('button', { name: 'Climate' }).should('not.exist');
    cy.findAllByRole('button', { name: 'REST' }).should('have.length', 1);
    cy.findAllByRole('button', { name: 'rest' }).should('not.exist');
    cy.contains(PARAGRAPH, 'REST is not rest.').should('exist');
  });

  it('renders no trigger inside a link', () => {
    cy.findByRole('link', { name: 'climate link' }).within(() => {
      // The term is matched inside the link, but stays plain text.
      cy.get('span.glossary-term')
        .should('have.length', 1)
        .and('have.text', 'climate')
        .and('not.have.class', 'glossary-term--active');
      cy.findAllByRole('button').should('not.exist');
    });
  });

  it('renders the trigger inline and selectable', () => {
    cy.findAllByRole('button', { name: 'climate' })
      .first()
      .should('have.css', 'display', 'inline')
      .and('have.css', 'user-select', 'text');
  });

  it('has no accessibility violations with a closed and an open popover', () => {
    cy.injectAxe();
    cy.checkWcagAA('main');
    cy.findAllByRole('button', { name: 'Climate Change' }).first().click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');
    // The popover renders in the portal container of Aurora's layout, the
    // element around header, main, and footer, outside main.
    cy.get('.glossary-popover').parents('.app-slot').should('have.length', 1);
    cy.checkWcagAA({ include: [['main'], ['.glossary-popover']] });
  });
});

// Aurora renders the title of the content through the same Plate leaves as
// the text.
describe('Titles', () => {
  const titleTrigger = () =>
    cy
      .findByRole('heading', { level: 1, name: 'The climate outlook' })
      .findByRole('button', { name: 'climate' });

  beforeEach(() => {
    createPublished(
      '/en',
      documentWithBlocks('outlook', 'The climate outlook', [
        ['title', { '@type': 'title' }],
        ['text', slate('Rain is likely.')],
      ]),
    );
    cy.visit('/en/outlook');
    titleTrigger().should('exist');
  });

  it('shows a tooltip for a term in the title', () => {
    titleTrigger().click();
    cy.findByRole('dialog', { name: 'Climate' })
      .should('be.visible')
      .and('contain.text', 'The average weather over a long time.');
  });

  // In Aurora every title can hold triggers, inside the heading element.
  it('has no accessibility violations with a trigger in the title, closed and open', () => {
    cy.injectAxe();
    cy.checkWcagAA('main');
    titleTrigger().click();
    cy.findByRole('dialog', { name: 'Climate' }).should('be.visible');
    cy.checkWcagAA({ include: [['main'], ['.glossary-popover']] });
  });
});

// The backend's output filter writes a link to a page of the site with the
// backend's address; the Aurora server turns it into the app's path.
describe('Links in definitions', () => {
  it("points a definition's link to the app's path", () => {
    apiRequest('GET', '/en/glossary')
      .its('body.UID')
      .then((uid) => {
        apiRequest('PATCH', '/en/glossary/climate-change', {
          definition: richText(
            `<p>A lasting change. <a href="resolveuid/${uid}">The glossary</a></p>`,
          ),
        });
      });
    cy.visit('/en/page');
    waitForTooltips();
    cy.findAllByRole('button', { name: 'Climate Change' }).first().click();
    cy.findByRole('dialog', { name: 'Climate Change' })
      .findByRole('link', { name: 'The glossary' })
      .should('have.attr', 'href', '/en/glossary');
  });
});

// The trigger is text with the role of a button, not a native button: a
// multi-word term wraps and is selected like the text around it.
/**
 * The lines the text inside `node` covers, as the tops of its text boxes,
 * top to bottom. Measured on the text, not on elements: a block has one
 * box however many lines it holds.
 */
function textLines(node) {
  const doc = node.ownerDocument;
  const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const tops = new Set();
  while (walker.nextNode()) {
    const range = doc.createRange();
    range.selectNodeContents(walker.currentNode);
    [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .forEach((rect) => tops.add(Math.round(rect.top)));
  }
  return [...tops].sort((a, b) => a - b);
}

describe('Trigger as text', () => {
  const TEXT = 'Words before Climate Change and words after it.';
  const TERM = 'Climate Change';

  /** The element of the Plate paragraph around `node`, Aurora's <p>. */
  const paragraphOf = (node) => node.closest('[data-slate-type="p"]');

  /**
   * The box of the paragraph's lines. Aurora puts the text of a paragraph
   * into an inner container whose width the block's width fixes, so the
   * lines follow that container, not the paragraph's element.
   */
  const linesOf = (paragraph) =>
    paragraph.querySelector(':scope > .block-inner-container');

  /** The top of the first character of `node`'s text, on its first line. */
  function firstCharacterTop(node) {
    const doc = node.ownerDocument;
    const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let first = walker.nextNode();
    while (first && !first.data.trim()) first = walker.nextNode();
    const range = doc.createRange();
    range.setStart(first, 0);
    range.setEnd(first, 1);
    return Math.round(range.getBoundingClientRect().top);
  }

  /**
   * Narrows the lines of `paragraph` so that the first word of the term at
   * `termNode` ends the first line and the rest of the term does not fit on
   * it.
   */
  function narrowAtTerm(paragraph, termNode) {
    const doc = paragraph.ownerDocument;
    const box = linesOf(paragraph);
    const word = doc.createRange();
    word.setStart(termNode.firstChild, 0);
    word.setEnd(termNode.firstChild, TERM.indexOf(' '));
    const start = termNode.getBoundingClientRect().left;
    const left = box.getBoundingClientRect().left;
    box.style.width = `${start - left + word.getBoundingClientRect().width + 4}px`;
  }

  /**
   * The same text with the term as plain text, after `paragraph`, in copies
   * of the paragraph's element and of the box of its lines.
   */
  function plainTextControl(paragraph) {
    const doc = paragraph.ownerDocument;
    const control = paragraph.cloneNode(false);
    const lines = linesOf(paragraph).cloneNode(false);
    const plain = doc.createElement('span');
    plain.textContent = TERM;
    lines.append('Words before ', plain, ' and words after it.');
    control.append(lines);
    paragraph.after(control);
    return { control, plain };
  }

  beforeEach(() => {
    createPublished(
      '/en',
      documentWithBlocks('wrap', 'Wrap', [
        ['title', { '@type': 'title' }],
        ['text', slate(TEXT)],
      ]),
    );
    cy.visit('/en/wrap');
    cy.findByRole('button', { name: TERM }).should('exist');
  });

  it('breaks a multi-word term at the line end like plain text', () => {
    cy.findByRole('button', { name: TERM }).then(($trigger) => {
      const trigger = $trigger[0];
      const paragraph = paragraphOf(trigger);
      expect(textLines(paragraph), 'one line before narrowing').to.have.length(
        1,
      );
      const { control, plain } = plainTextControl(paragraph);
      narrowAtTerm(paragraph, trigger);
      narrowAtTerm(control, plain);
      expect(textLines(plain), 'plain-text control').to.have.length(2);
      expect(textLines(trigger), 'term').to.have.length(2);
      // The term starts on the paragraph's first line, like the control.
      expect(textLines(trigger)[0], 'term on the first line').to.equal(
        firstCharacterTop(paragraph),
      );
      expect(textLines(plain)[0], 'control on the first line').to.equal(
        firstCharacterTop(control),
      );
      control.remove();
    });
  });

  it('includes a term in the text of a selected paragraph', () => {
    cy.findByRole('button', { name: TERM }).then(($trigger) => {
      const paragraph = paragraphOf($trigger[0]);
      const doc = paragraph.ownerDocument;
      const selection = doc.defaultView.getSelection();
      const { control } = plainTextControl(paragraph);

      // A range over the whole paragraph.
      const range = doc.createRange();
      range.selectNodeContents(paragraph);
      selection.removeAllRanges();
      selection.addRange(range);
      expect(selection.toString().trim(), 'range selection').to.equal(TEXT);

      // The browser extends the selection word by word, as with
      // Ctrl+Shift+Right, until it stops growing or leaves the paragraph.
      const wordByWord = (node) => {
        selection.removeAllRanges();
        selection.collapse(node, 0);
        let text = '';
        for (let step = 0; step < 40; step += 1) {
          selection.modify('extend', 'forward', 'word');
          const next = selection.toString();
          if (next === text || !node.contains(selection.focusNode)) break;
          text = next;
        }
        selection.removeAllRanges();
        return text.trim();
      };
      expect(wordByWord(control), 'plain-text control').to.include(TERM);
      expect(wordByWord(paragraph), 'word by word').to.equal(
        wordByWord(control),
      );
      control.remove();
    });
  });
});

describe('Tooltips and client-side navigation', () => {
  it('closes the popover on client-side navigation', () => {
    // Opened by press, closed by the browser's Back button: no press outside.
    cy.intercept('GET', termsRoute('en')).as('terms');
    cy.visit('/en');
    // Aurora hydrates when the browser is idle, and the terms are requested
    // after hydration: from then on the router handles the link. /en shows
    // no term to wait for.
    cy.wait('@terms');
    cy.markWindow();
    cy.get('#navigation').findByRole('link', { name: 'Page' }).click();
    cy.location('pathname').should('eq', '/en/page');
    waitForTooltips();
    cy.findAllByRole('button', { name: 'Climate Change' }).first().click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');

    cy.go('back');
    cy.location('pathname').should('eq', '/en');
    cy.findByRole('dialog').should('not.exist');
    cy.windowIsMarked();
  });

  it('closes a popover opened by hover when a link is followed with the keyboard', () => {
    cy.visit('/en/page');
    cy.markWindow();
    waitForTooltips();
    cy.findAllByRole('button', { name: 'Climate Change' })
      .first()
      .pointerEnter();
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');

    cy.findByRole('link', { name: 'climate link' }).focus();
    // Moving the focus does not close a popover opened by hover.
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');
    cy.press(Cypress.Keyboard.Keys.ENTER);
    cy.location('pathname').should('eq', '/de/seite');
    cy.findByRole('dialog').should('not.exist');
    cy.windowIsMarked();
  });
});

describe('Logged-in editors', () => {
  const GLOSSARY_MARKUP = '.glossary-text, .glossary-term';

  /**
   * Records each element with the package's markup that is added to the page
   * while the location is a page of the CMS UI, from now on: a render of
   * the CMS UI that shows it for a moment only is recorded too.
   */
  function recordGlossaryMarkupInCmsUi() {
    cy.window().then((win) => {
      const added = [];
      const observer = new win.MutationObserver((records) => {
        if (!win.location.pathname.startsWith('/@@')) return;
        records.forEach((record) => {
          record.addedNodes.forEach((node) => {
            if (
              node.nodeType === Node.ELEMENT_NODE &&
              (node.matches(GLOSSARY_MARKUP) ||
                node.querySelector(GLOSSARY_MARKUP))
            ) {
              added.push(`${win.location.pathname}: ${node.outerHTML}`);
            }
          });
        });
      });
      observer.observe(win.document.documentElement, {
        childList: true,
        subtree: true,
      });
      win.__glossaryMarkupInCmsUi = added;
    });
  }

  const noGlossaryMarkupInCmsUi = () =>
    cy.window().its('__glossaryMarkupInCmsUi').should('deep.equal', []);

  it('shows tooltips in the view and none in the toolbar or the CMS UI', () => {
    cy.auroraLoginElsewhere(SITE_ADMIN.login, SITE_ADMIN.password);
    cy.visit('/en/page');
    toolbar().find('a[aria-label="Edit"]').should('exist');
    waitForTooltips();
    // Version 1 counts four: Aurora renders neither the grid nor the card of
    // the fixture's page, two blocks that it does not know.
    cy.get('main')
      .findAllByRole('button', { name: 'climate' })
      .should('have.length', 2);
    toolbar().find(GLOSSARY_MARKUP).should('not.exist');

    // To the edit form without a reload: the terms stay in the tab.
    recordGlossaryMarkupInCmsUi();
    cy.markWindow();
    toolbar().find('a[aria-label="Edit"]').click();
    cy.location('pathname').should('eq', '/@@edit/en/page');
    cy.contains('[contenteditable="true"]', 'Climate Change affects').should(
      'exist',
    );
    cy.windowIsMarked();
    cy.get(GLOSSARY_MARKUP).should('not.exist');

    // Back to the page, and to the add form from there.
    cy.go('back');
    cy.location('pathname').should('eq', '/en/page');
    waitForTooltips();
    toolbar().find('button[aria-label="Add content"]').click();
    toolbar().contains('[role="menuitem"]', 'Page').click();
    cy.location('pathname').should('eq', '/@@add/en/page');
    cy.get('[contenteditable="true"]').should('exist');
    cy.windowIsMarked();
    cy.get(GLOSSARY_MARKUP).should('not.exist');
    noGlossaryMarkupInCmsUi();
  });
});

describe('Console', () => {
  /** Watches the page's console.error from its first script on. */
  const spyOnConsoleError = (win) => {
    cy.spy(win.console, 'error').as('consoleError');
  };

  /** Visits pages with tooltips, as a reader does, after the first load. */
  function readPages() {
    waitForTooltips();
    cy.findAllByRole('button', { name: 'Climate Change' }).first().click();
    cy.findByRole('dialog', { name: 'Climate Change' }).should('be.visible');
    cy.press(Cypress.Keyboard.Keys.ESC);
    cy.findByRole('link', { name: 'climate link' }).click();
    cy.location('pathname').should('eq', '/de/seite');
    cy.findByRole('button', { name: 'Klima' }).should('exist');
    cy.go('back');
    waitForTooltips();
  }

  it("logs no error to the console but Aurora's hydration error", () => {
    cy.visit('/en/page', { onBeforeLoad: spyOnConsoleError });
    // The spy watches this window only: a full page load would blind it.
    cy.markWindow();
    readPages();
    cy.windowIsMarked();
    cy.get('@consoleError').then((spy) => {
      const others = spy.args
        .map((args) => args.map(String).join(' '))
        .filter((message) => !HYDRATION_ERROR.test(message));
      expect(others, 'console errors').to.deep.equal([]);
    });
  });

  // Blocked upstream: Plone Aurora 1.0.0-alpha.36 raises React's hydration
  // error #418 on every page, without the glossary too. The development
  // server names its cause: the client renders React Router's
  // `<link data-react-router-critical-css>` in `<head>`, which the server's
  // HTML lacks. React reports only the first difference, so the error hides
  // any later one, the glossary's included. Remove the skip once Aurora
  // hydrates without the error; until then the glossary's markup is pinned
  // by the hydration tests of the adapter in jsdom.
  it.skip('raises no hydration error', () => {
    const hydrationErrors = [];
    cy.on('uncaught:exception', (error) => {
      if (HYDRATION_ERROR.test(error.message)) {
        hydrationErrors.push(error.message);
      }
    });
    cy.visit('/en/page', { onBeforeLoad: spyOnConsoleError });
    readPages();
    cy.get('@consoleError').then((spy) => {
      const logged = spy.args
        .map((args) => args.map(String).join(' '))
        .filter((message) => HYDRATION_ERROR.test(message));
      expect([...hydrationErrors, ...logged], 'hydration errors').to.deep.equal(
        [],
      );
    });
  });
});

describe('Failed requests', () => {
  it('leaves the page readable when the request for the terms fails', () => {
    cy.intercept('GET', termsRoute('en'), { forceNetworkError: true }).as(
      'terms',
    );
    cy.visit('/en/page', {
      onBeforeLoad: (win) => cy.spy(win, 'fetch').as('fetch'),
    });
    cy.wait('@terms');
    // Give the app the time to handle the failure before looking.
    cy.wait(1000);
    cy.findByRole('heading', { level: 1, name: 'Page' }).should('exist');
    cy.contains(PARAGRAPH, PAGE_TEXT).should('be.visible');
    cy.get('main span.glossary-text').should('have.length.at.least', 2);
    cy.get('.glossary-term__trigger').should('not.exist');
    // Not Aurora's error page, which replaces the whole page.
    cy.contains('An unexpected error occurred.').should('not.exist');
    // The app does not repeat the failed request. The browser's own network
    // stack does, a few times within milliseconds, so the intercepted
    // requests are not counted: the app's calls of fetch are.
    cy.get('@fetch').then((spy) => {
      const calls = spy.args.filter(([url]) =>
        termsRoute('en').test(String(url)),
      );
      expect(calls, 'requests for the terms').to.have.length(1);
    });
  });
});
