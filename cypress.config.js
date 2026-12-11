const path = require('path');
const { defineConfig } = require('cypress');

// The Makefile of the Volto app runs Cypress from volto/core/packages/volto
// with this file as its configuration, so every path is anchored here, not
// at the working directory.
const cypressFolder = path.join(__dirname, 'cypress');
// Generated files go where the reusable CI workflow
// (plone/meta frontend-acceptance.yml) uploads them from after a failure.
const outputFolder = path.join(__dirname, 'acceptance', 'cypress');

module.exports = defineConfig({
  viewportWidth: 1280,
  viewportHeight: 1280,
  // No silent retries: a test that needs one is flaky and must fail.
  // CI sets CYPRESS_RETRIES, which overrides this file; the make targets pass
  // --config retries=0, which overrides the environment.
  retries: 0,
  video: false,
  fixturesFolder: path.join(cypressFolder, 'fixtures'),
  screenshotsFolder: path.join(outputFolder, 'screenshots'),
  videosFolder: path.join(outputFolder, 'videos'),
  downloadsFolder: path.join(outputFolder, 'downloads'),
  // Values for the browser code come through Cypress.expose(); the
  // deprecated Cypress.env() in browser code is switched off.
  allowCypressEnv: false,
  expose: {
    // The axe-core version of the unit tests (packages/plone-glossary-core), with
    // the WCAG 2.2 rules; cypress-axe would read Volto's older copy relative
    // to the working directory.
    AXE_CORE_PATH: require.resolve('axe-core/axe.min.js', {
      paths: [path.join(__dirname, 'packages', 'plone-glossary-core')],
    }),
  },
  e2e: {
    baseUrl: 'http://localhost:3000',
    specPattern: path.join(cypressFolder, 'tests/**/*.cy.{js,jsx,ts,tsx}'),
    supportFile: path.join(cypressFolder, 'support/e2e.js'),
    setupNodeEvents(on) {
      on('task', {
        // Prints a line to the terminal of `cypress run`.
        log(message) {
          // eslint-disable-next-line no-console
          console.log(message);
          return null;
        },
      });
    },
  },
});
