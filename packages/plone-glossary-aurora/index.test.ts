// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import config from '@plone/registry';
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

  it("names the route's file by its path in the package", () => {
    expect(
      fs.existsSync(path.join(__dirname, 'routes', 'tooltipTerms.ts')),
    ).toBe(true);
  });
});
