import '@testing-library/cypress/add-commands';
import { apiLogin } from './fixture';

const { TAB } = Cypress.Keyboard.Keys;

// Every WCAG level A and AA tag the injected axe-core knows, as in the unit
// tests (packages/plone-glossary-core/react/test-utils.ts). Best-practice
// rules stay out.
function wcagTags(axe) {
  return [...new Set(axe.getRules().flatMap((rule) => rule.tags))].filter(
    (tag) => /^wcag2\d?a{1,2}$/.test(tag),
  );
}

function logViolations(violations) {
  cy.task(
    'log',
    violations
      .map(
        ({ id, nodes }) =>
          `axe ${id}: ${nodes.map((node) => node.html).join(' | ')}`,
      )
      .join('\n'),
  );
}

// The package's own axe-core (cypress.config.js), not the one of Volto's
// cypress-axe: the Makefile runs Cypress from volto/core/packages/volto.
Cypress.Commands.overwrite('injectAxe', (injectAxe, options = {}) =>
  injectAxe({ axeCorePath: Cypress.expose('AXE_CORE_PATH'), ...options }),
);

/** Fails on any WCAG A or AA violation inside `context`. Needs cy.injectAxe(). */
Cypress.Commands.add('checkWcagAA', (context) => {
  cy.window({ log: false }).then((win) => {
    cy.checkA11y(
      context,
      { runOnly: { type: 'tag', values: wcagTags(win.axe) } },
      logViolations,
    );
  });
});

/** A mouse pointer entering the element, as react-aria's useHover sees it. */
Cypress.Commands.add('pointerEnter', { prevSubject: 'element' }, (subject) =>
  cy.wrap(subject).trigger('pointerover', {
    eventConstructor: 'PointerEvent',
    pointerType: 'mouse',
  }),
);

/**
 * Presses Tab, with real key events, until the focused element matches
 * `predicate`, at most `limit` times.
 */
Cypress.Commands.add('tabUntil', (predicate, limit = 80) => {
  const step = (remaining) => {
    cy.press(TAB);
    cy.document({ log: false }).then((doc) => {
      const element = doc.activeElement;
      if (element && predicate(element)) return;
      if (remaining <= 1) {
        throw new Error(`Tab did not reach the element in ${limit} presses`);
      }
      step(remaining - 1);
    });
  };
  step(limit);
});

/** Marks the current window, to tell a client-side navigation from a reload. */
Cypress.Commands.add('markWindow', () =>
  cy.window({ log: false }).then((win) => {
    win.__acceptanceMarker = true;
  }),
);

Cypress.Commands.add('windowIsMarked', () =>
  cy.window({ log: false }).its('__acceptanceMarker').should('equal', true),
);

/** Asserts, with retries, that the whole element lies inside the viewport. */
Cypress.Commands.add(
  'isInsideViewport',
  { prevSubject: 'element' },
  (subject) =>
    cy.window({ log: false }).then((win) =>
      cy.wrap(subject, { log: false }).should(($element) => {
        const rect = $element[0].getBoundingClientRect();
        // One pixel of tolerance for subpixel positions.
        expect(rect.top, 'top').to.be.at.least(-1);
        expect(rect.bottom, 'bottom').to.be.at.most(win.innerHeight + 1);
        expect(rect.left, 'left').to.be.at.least(-1);
        expect(rect.right, 'right').to.be.at.most(
          win.document.documentElement.clientWidth + 1,
        );
      }),
    ),
);

/** Logs in as the site administrator, as Volto's login form does. */
Cypress.Commands.add('loginAsAdmin', () =>
  apiLogin().then((token) => cy.setCookie('auth_token', token)),
);

/**
 * The body of `doc`. An image named `body`, which a definition may hold,
 * replaces `document.body`; the getter on the prototype cannot be replaced.
 */
const bodyOf = (doc) => Reflect.get(Document.prototype, 'body', doc);

/** A short description of an element for an error message. */
const describeElement = (element) =>
  element ? element.outerHTML.slice(0, 80) : String(element);

/**
 * Starts at the top of the page and presses Tab, with real key events, until
 * the focus reaches the end of the page, at most `limit` times. Yields
 * `{ stops }`, the focused elements in order.
 *
 * `cy.press` sends the key to the browser without focusing the application's
 * frame first. The walk therefore waits until the frame and its start
 * element have the focus. Its end is an element of its own after everything
 * on the page: browsers differ in what a Tab past the last element does, so
 * the walk does not guess the end. A key that does not move the focus, or a
 * focus that goes to the body or back to an element before the end, fails
 * the walk instead of ending it with too few stops.
 */
Cypress.Commands.add('tabThroughPage', (limit = 200) => {
  const stops = [];
  let start;
  let end;
  cy.document({ log: false }).then((doc) => {
    // Temporary focus points before and after everything else on the page.
    start = doc.createElement('span');
    start.tabIndex = -1;
    bodyOf(doc).prepend(start);
    start.addEventListener('blur', () => start.remove(), { once: true });
    end = doc.createElement('span');
    end.tabIndex = 0;
    bodyOf(doc).append(end);
  });
  cy.window({ log: false }).should((win) => {
    const doc = win.document;
    if (!doc.hasFocus() || doc.activeElement !== start) {
      win.focus();
      start.focus();
    }
    expect(doc.hasFocus(), 'the page has the focus').to.equal(true);
    expect(
      doc.activeElement === start,
      'the start of the walk has the focus',
    ).to.equal(true);
  });
  const step = (remaining, previous) => {
    cy.press(TAB);
    cy.document({ log: false }).then((doc) => {
      const element = doc.activeElement;
      if (element === end) {
        end.remove();
        return;
      }
      if (element === previous) {
        throw new Error(
          `Tab did not move the focus from ${describeElement(previous)}`,
        );
      }
      if (!element || element === bodyOf(doc) || stops.includes(element)) {
        throw new Error(
          `Tab moved the focus to ${describeElement(element)} before the end of the page`,
        );
      }
      stops.push(element);
      if (remaining <= 1) {
        throw new Error(
          `Tab did not reach the end of the page in ${limit} presses`,
        );
      }
      step(remaining - 1, element);
    });
  };
  step(limit, start);
  // An object, so Cypress does not turn the elements into a jQuery object.
  return cy.wrap({ stops }, { log: false });
});
