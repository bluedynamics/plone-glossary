import { DEFAULT_ACTIVATION_SETTINGS, withDefaults } from './settings';
import type { RouteSupport } from './settings';

/** A router that matches strings only, and cannot parse `bad(`. */
const routes: RouteSupport<string> = {
  isRoute: (value): value is string =>
    typeof value === 'string' && value !== 'bad(',
  defaultRoutes: ['/'],
};

const defaults = {
  tooltipRoutes: ['/'],
  tooltipRootSelector: 'main',
  caseSensitive: false,
  matchOnlyFirstOccurrence: false,
  mentionTermInTooltip: false,
  showAlphabetNavigation: true,
};

describe('DEFAULT_ACTIVATION_SETTINGS', () => {
  it('has the activation defaults', () => {
    expect(DEFAULT_ACTIVATION_SETTINGS).toEqual({
      matchOnlyFirstOccurrence: false,
      tooltipRootSelector: 'main',
    });
  });
});

describe('withDefaults', () => {
  it('gives the documented defaults', () => {
    expect(withDefaults(undefined, routes)).toEqual(defaults);
  });

  it.each(['x', null, [], 5])(
    'gives the defaults for the configuration %j',
    (configured) => {
      expect(withDefaults(configured, routes)).toEqual(defaults);
    },
  );

  it('merges partial settings over the defaults', () => {
    expect(withDefaults({ caseSensitive: true }, routes)).toEqual({
      ...defaults,
      caseSensitive: true,
    });
  });

  it('takes a selector and booleans of the right type', () => {
    expect(
      withDefaults(
        { tooltipRootSelector: '#content', caseSensitive: true },
        routes,
      ),
    ).toEqual({
      ...defaults,
      tooltipRootSelector: '#content',
      caseSensitive: true,
    });
  });

  it('ignores settings of the wrong type', () => {
    expect(
      withDefaults(
        {
          tooltipRoutes: 5,
          tooltipRootSelector: 7,
          caseSensitive: 'yes',
          matchOnlyFirstOccurrence: 1,
          mentionTermInTooltip: null,
          showAlphabetNavigation: 'no',
        },
        routes,
      ),
    ).toEqual(defaults);
  });

  it('shares no array with the defaults or the configuration', () => {
    withDefaults(undefined, routes).tooltipRoutes.push('/changed');
    expect(routes.defaultRoutes).toEqual(['/']);
    expect(withDefaults(undefined, routes).tooltipRoutes).toEqual(['/']);
    const given = ['/docs'];
    withDefaults({ tooltipRoutes: given }, routes).tooltipRoutes.push('/x');
    expect(given).toEqual(['/docs']);
  });

  it('takes a single route as a list of one', () => {
    expect(
      withDefaults({ tooltipRoutes: '/docs' }, routes).tooltipRoutes,
    ).toEqual(['/docs']);
  });

  it('leaves out routes that are unusable and keeps the usable ones', () => {
    expect(
      withDefaults(
        { tooltipRoutes: [null, '/docs', 42, 'bad(', '/faq'] },
        routes,
      ).tooltipRoutes,
    ).toEqual(['/docs', '/faq']);
  });

  it('falls back to the default routes when every route is unusable', () => {
    expect(
      withDefaults({ tooltipRoutes: [null, 42, 'bad('] }, routes).tooltipRoutes,
    ).toEqual(['/']);
    expect(
      withDefaults({ tooltipRoutes: 'bad(' }, routes).tooltipRoutes,
    ).toEqual(['/']);
  });

  it('keeps an empty route list', () => {
    expect(withDefaults({ tooltipRoutes: [] }, routes).tooltipRoutes).toEqual(
      [],
    );
  });

  it('copies object routes shallowly', () => {
    const objects: RouteSupport<string | { path: string }> = {
      isRoute: (value): value is string | { path: string } =>
        typeof value === 'string' ||
        (!!value && typeof (value as { path?: unknown }).path === 'string'),
      defaultRoutes: ['/', { path: '/d' }],
    };
    const given = { path: '/news' };
    const result = withDefaults({ tooltipRoutes: [given] }, objects);
    expect(result.tooltipRoutes).toEqual([{ path: '/news' }]);
    expect(result.tooltipRoutes[0]).not.toBe(given);
    const fallback = withDefaults({ tooltipRoutes: [1] }, objects);
    expect(fallback.tooltipRoutes).toEqual(['/', { path: '/d' }]);
    expect(fallback.tooltipRoutes[1]).not.toBe(objects.defaultRoutes[1]);
  });

  it('asks isRoute about each entry of the list', () => {
    const asked: unknown[] = [];
    const isRoute = (value: unknown): value is string => {
      asked.push(value);
      return true;
    };
    withDefaults(
      { tooltipRoutes: ['/a', 3, '/b'] },
      { isRoute, defaultRoutes: ['/'] },
    );
    expect(asked).toEqual(['/a', 3, '/b']);
  });

  it('keeps keys it does not know', () => {
    expect(withDefaults({ other: 1 }, routes)).toEqual({
      ...defaults,
      other: 1,
    });
  });

  it('falls back for a setting that is undefined', () => {
    expect(
      withDefaults(
        { caseSensitive: undefined, tooltipRoutes: ['/docs'] },
        routes,
      ),
    ).toEqual({ ...defaults, tooltipRoutes: ['/docs'] });
  });
});
