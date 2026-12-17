// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import config from '@plone/registry';
import GlossaryTermsLoader from './components/GlossaryTermsLoader';
import applyConfig from './index';

describe('applyConfig', () => {
  const returned = applyConfig(config);

  it('returns the configuration it was given', () => {
    expect(returned).toBe(config);
  });

  // The shape of Aurora's own resource routes below a path, such as
  // `@queryStringOptions`: a prefix with a splat route.
  it('registers the route of the tooltip terms', () => {
    expect(config.routes).toContainEqual({
      type: 'prefix',
      path: '@glossary-tooltip-terms',
      children: [
        {
          type: 'route',
          path: '*',
          file: '@bluedynamics/plone-glossary-aurora/routes/tooltipTerms.ts',
        },
      ],
    });
  });

  it('registers the route of the glossary view', () => {
    expect(config.routes).toContainEqual({
      type: 'prefix',
      path: '@glossary-terms',
      children: [
        {
          type: 'route',
          path: '*',
          file: '@bluedynamics/plone-glossary-aurora/routes/glossaryTerms.ts',
        },
      ],
    });
  });

  // The slot above the content renders on the public pages only, so the
  // terms are loaded there and not in the CMS UI.
  it('registers the loader of the terms in the slot above the content', () => {
    expect(
      config.getSlotComponent('aboveContent', 'glossary-terms-loader'),
    ).toEqual([{ component: GlossaryTermsLoader, predicates: undefined }]);
  });

  it("names each route's file by its path in the package", () => {
    for (const file of ['tooltipTerms.ts', 'glossaryTerms.ts']) {
      expect(fs.existsSync(path.join(__dirname, 'routes', file))).toBe(true);
    }
  });
});
