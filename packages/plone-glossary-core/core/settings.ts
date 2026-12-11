/**
 * The defaults of the settings that the activation carries: the activation
 * applies the same values until a frontend configures it.
 */
export const DEFAULT_ACTIVATION_SETTINGS = {
  matchOnlyFirstOccurrence: false,
  tooltipRootSelector: 'main',
} as const;

/** The settings of the package, as a frontend's configuration holds them. */
export interface GlossarySettings<Route> {
  tooltipRoutes: Route[];
  tooltipRootSelector: string;
  caseSensitive: boolean;
  matchOnlyFirstOccurrence: boolean;
  mentionTermInTooltip: boolean;
  showAlphabetNavigation: boolean;
}

/**
 * What a frontend's router decides: which values it can match as a route,
 * and the routes that apply when the configuration gives none.
 */
export interface RouteSupport<Route> {
  /**
   * Whether the router can match the value as a route. It must not throw:
   * the routes are matched while the page renders, where a value that the
   * router cannot parse would break the page.
   */
  isRoute(value: unknown): value is Route;
  /**
   * The routes of the default setting. `withDefaults` copies them without
   * passing them through `isRoute`, so they must be routes that `isRoute`
   * accepts.
   */
  defaultRoutes: readonly Route[];
}

const BOOLEANS = [
  'caseSensitive',
  'matchOnlyFirstOccurrence',
  'mentionTermInTooltip',
  'showAlphabetNavigation',
] as const;

const DEFAULT_BOOLEANS = {
  caseSensitive: false,
  matchOnlyFirstOccurrence:
    DEFAULT_ACTIVATION_SETTINGS.matchOnlyFirstOccurrence,
  mentionTermInTooltip: false,
  showAlphabetNavigation: true,
} as const;

/** A route that is an object is copied shallowly. */
function copyRoute<Route>(route: Route): Route {
  return typeof route === 'object' && route !== null ? { ...route } : route;
}

/**
 * The usable routes of a setting, each a copy; a single route is a list of
 * one. A list whose entries are all unusable is no setting at all, so a
 * mistake does not switch the tooltips off everywhere. An empty list stays
 * empty: tooltips on no route.
 */
function routesOf<Route>(
  value: unknown,
  support: RouteSupport<Route>,
): Route[] | undefined {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const routes = list
    .filter((entry): entry is Route => support.isRoute(entry))
    .map(copyRoute);
  return routes.length > 0 || (Array.isArray(value) && value.length === 0)
    ? routes
    : undefined;
}

/**
 * The defaults, overridden by every setting that has the right type. A
 * setting that is `undefined` or of another type is ignored, so a mistake in
 * the project's configuration cannot break the page; a route that the
 * frontend's `RouteSupport` does not accept is left out. The result shares
 * no array or route with the defaults or the configuration, a caller may
 * change it. Other keys are kept. It takes any value: a frontend's
 * configuration type does not know these settings, and nothing checks the
 * project's configuration before this function.
 */
export function withDefaults<Route>(
  configured: unknown,
  routes: RouteSupport<Route>,
): GlossarySettings<Route> {
  const given: Record<string, unknown> =
    configured && typeof configured === 'object' ? { ...configured } : {};
  const settings: Record<string, unknown> = Object.fromEntries(
    Object.entries(given).filter(([, value]) => value !== undefined),
  );
  settings['tooltipRoutes'] =
    routesOf(given['tooltipRoutes'], routes) ??
    routes.defaultRoutes.map(copyRoute);
  settings['tooltipRootSelector'] =
    typeof given['tooltipRootSelector'] === 'string'
      ? given['tooltipRootSelector']
      : DEFAULT_ACTIVATION_SETTINGS.tooltipRootSelector;
  for (const key of BOOLEANS) {
    settings[key] =
      typeof given[key] === 'boolean' ? given[key] : DEFAULT_BOOLEANS[key];
  }
  return settings as unknown as GlossarySettings<Route>;
}
