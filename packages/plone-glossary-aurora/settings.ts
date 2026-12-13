// The settings of the Aurora adapter, under `config.settings.glossary`, with
// the defaults and rules of the core and the routes of React Router.
import {
  withDefaults,
  type GlossarySettings,
  type RouteSupport,
} from '@bluedynamics/plone-glossary-core/core';
import config from '@plone/registry';
import { matchPath, type PathPattern } from 'react-router';

/** A route of `tooltipRoutes`: a path pattern of React Router, or its options. */
export type TooltipRoute = string | PathPattern;

/**
 * Whether React Router can compile the route's pattern. It builds a regular
 * expression from it and throws for some patterns, such as `/a???`; the
 * routes are matched while the page renders, where that would break it.
 */
function compiles(route: TooltipRoute): boolean {
  try {
    matchPath(route, '/');
    return true;
  } catch {
    return false;
  }
}

function isRoute(value: unknown): value is TooltipRoute {
  return (
    (typeof value === 'string' ||
      (typeof value === 'object' &&
        value !== null &&
        typeof (value as { path?: unknown }).path === 'string')) &&
    compiles(value as TooltipRoute)
  );
}

/**
 * What React Router matches as a tooltip route. It matches a pattern to the
 * end of the path, so the default is `/*`, every path of the app: `/` would
 * be the site root alone.
 */
export const routeSupport: RouteSupport<TooltipRoute> = {
  isRoute,
  defaultRoutes: ['/*'],
};

/** The settings, with the defaults of the core, read on every call. */
export function getGlossarySettings(): GlossarySettings<TooltipRoute> {
  return withDefaults(config.settings['glossary'], routeSupport);
}

/** Whether `pathname` matches one of the tooltip routes `routes`. */
export function isTooltipRoute(
  pathname: string,
  routes: readonly TooltipRoute[],
): boolean {
  return routes.some((route) => matchPath(route, pathname) !== null);
}
