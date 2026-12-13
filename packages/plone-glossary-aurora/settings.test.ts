// @vitest-environment node
import config from '@plone/registry';
import {
  getGlossarySettings,
  isTooltipRoute,
  routeSupport,
  type TooltipRoute,
} from './settings';

afterEach(() => {
  delete config.settings['glossary'];
});

/** The defaults: tooltips on every path of the app. */
const defaults = {
  tooltipRoutes: ['/*'],
  tooltipRootSelector: 'main',
  caseSensitive: false,
  matchOnlyFirstOccurrence: false,
  mentionTermInTooltip: false,
  showAlphabetNavigation: true,
};

describe('the settings of the Aurora adapter', () => {
  it('have the defaults without a configuration', () => {
    expect(getGlossarySettings()).toEqual(defaults);
  });

  it('read config.settings.glossary on every call', () => {
    config.settings['glossary'] = { caseSensitive: true };
    expect(getGlossarySettings()).toEqual({ ...defaults, caseSensitive: true });
    config.settings['glossary'] = { caseSensitive: false };
    expect(getGlossarySettings().caseSensitive).toBe(false);
  });

  it('take a configured list of routes', () => {
    config.settings['glossary'] = { tooltipRoutes: ['/en/*', '/de/*'] };
    expect(getGlossarySettings().tooltipRoutes).toEqual(['/en/*', '/de/*']);
  });

  it('take a single route as a list of one', () => {
    config.settings['glossary'] = { tooltipRoutes: '/en/*' };
    expect(getGlossarySettings().tooltipRoutes).toEqual(['/en/*']);
  });

  it("take a route as React Router's path pattern, and copy it", () => {
    const route = { path: '/en/*' };
    config.settings['glossary'] = { tooltipRoutes: [route] };
    const { tooltipRoutes } = getGlossarySettings();
    expect(tooltipRoutes).toEqual([{ path: '/en/*' }]);
    expect(tooltipRoutes[0]).not.toBe(route);
  });

  it('drop values that are no route and keep the rest', () => {
    config.settings['glossary'] = {
      tooltipRoutes: [1, {}, { path: 1 }, null, '/en/*', { path: '/de/*' }],
    };
    expect(getGlossarySettings().tooltipRoutes).toEqual([
      '/en/*',
      { path: '/de/*' },
    ]);
  });

  it('give the default routes only when no given route is usable', () => {
    config.settings['glossary'] = { tooltipRoutes: [1, {}, { path: 1 }] };
    expect(getGlossarySettings().tooltipRoutes).toEqual(['/*']);
    config.settings['glossary'] = { tooltipRoutes: 1 };
    expect(getGlossarySettings().tooltipRoutes).toEqual(['/*']);
    // An empty list is a setting: tooltips on no route.
    config.settings['glossary'] = { tooltipRoutes: [] };
    expect(getGlossarySettings().tooltipRoutes).toEqual([]);
  });

  // React Router 8.5.0 builds a regular expression from the pattern without
  // escaping `?`, and these patterns make it throw. The routes are matched
  // while the page renders, where that would break the page.
  it.each(['/a???', '/???'])(
    'drop the pattern %s, which React Router cannot compile',
    (pattern) => {
      config.settings['glossary'] = { tooltipRoutes: [pattern, '/en/*'] };
      expect(getGlossarySettings().tooltipRoutes).toEqual(['/en/*']);
      config.settings['glossary'] = { tooltipRoutes: [{ path: pattern }] };
      expect(getGlossarySettings().tooltipRoutes).toEqual(['/*']);
    },
  );
});

describe('the route support', () => {
  it('has default routes that it accepts itself', () => {
    expect(routeSupport.defaultRoutes).toEqual(['/*']);
    expect(routeSupport.defaultRoutes.every(routeSupport.isRoute)).toBe(true);
  });
});

describe('isTooltipRoute', () => {
  it('matches a path below a route with a splat', () => {
    expect(isTooltipRoute('/en/page', ['/*'])).toBe(true);
    expect(isTooltipRoute('/', ['/*'])).toBe(true);
    expect(isTooltipRoute('/en/page', ['/en/*'])).toBe(true);
  });

  it('does not match a path outside every route', () => {
    expect(isTooltipRoute('/en/page', ['/de/*'])).toBe(false);
    expect(isTooltipRoute('/en/page', [])).toBe(false);
  });

  // React Router 8 matches a pattern to the end of the path, so `/` is the
  // site root alone, and the default is `/*`.
  it('matches `/` only on the site root', () => {
    expect(isTooltipRoute('/', ['/'])).toBe(true);
    expect(isTooltipRoute('/en/page', ['/'])).toBe(false);
  });

  it("matches React Router's path patterns", () => {
    const routes: TooltipRoute[] = [{ path: '/en', end: false }];
    expect(isTooltipRoute('/en/page', routes)).toBe(true);
    expect(isTooltipRoute('/de/seite', routes)).toBe(false);
  });
});
