// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import config from '@plone/registry';
import GlossaryTermsLoader from './components/GlossaryTermsLoader';
import GlossaryView from './components/GlossaryView';
import applyConfig from './index';

describe('applyConfig', () => {
  // The view of another content type, registered before the adapter, as
  // Plone Aurora's own add-ons register theirs.
  const OtherView = () => null;
  config.views.contentTypesViews = { 'News Item': OtherView };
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

  // Aurora renders the view of the content's type in place of the whole
  // content area.
  it('registers the glossary view as the view of the content type Glossary', () => {
    expect(config.views.contentTypesViews['Glossary']).toBe(GlossaryView);
  });

  it('keeps the views of other content types', () => {
    expect(config.views.contentTypesViews['News Item']).toBe(OtherView);
  });

  it("names each route's file by its path in the package", () => {
    for (const file of ['tooltipTerms.ts', 'glossaryTerms.ts']) {
      expect(fs.existsSync(path.join(__dirname, 'routes', file))).toBe(true);
    }
  });
});
