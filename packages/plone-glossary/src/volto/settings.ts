import { matchPath } from 'react-router';
import config from '@plone/volto/registry';
import { withDefaults as withDefaultsOf } from '@bluedynamics/plone-glossary-core/core';
import type {
  GlossarySettings as CoreGlossarySettings,
  RouteSupport,
} from '@bluedynamics/plone-glossary-core/core';

/**
 * A route as `match` of Volto's `appExtras` takes it: a path pattern, or the
 * options of react-router's `matchPath` with a string `path`.
 */
export type TooltipRoute =
  | string
  | { path: string; exact?: boolean; strict?: boolean; sensitive?: boolean };

export type GlossarySettings = CoreGlossarySettings<TooltipRoute>;

/** The defaults merged under `config.settings.glossary`, read on every call. */
export function getGlossarySettings(): GlossarySettings {
  return withDefaults(config.settings?.['glossary']);
}

/**
 * Whether react-router can compile the route's pattern. It throws a
 * `SyntaxError` for some patterns, such as `/(?<x>y)`; the routes are
 * matched while the page renders, where that would break the page.
 */
function compiles(route: TooltipRoute): boolean {
  try {
    matchPath('/', route);
    return true;
  } catch {
    return false;
  }
}

function isRoute(route: unknown): route is TooltipRoute {
  return (
    (typeof route === 'string' ||
      (!!route &&
        typeof route === 'object' &&
        typeof (route as { path?: unknown }).path === 'string')) &&
    compiles(route as TooltipRoute)
  );
}

const routeSupport: RouteSupport<TooltipRoute> = {
  isRoute,
  defaultRoutes: ['/'],
};

/**
 * The defaults, overridden by every setting that has the right type. A
 * setting that is `undefined` or of another type is ignored, so a mistake in
 * the project's configuration cannot break the page; a route that is neither
 * a string nor `matchPath` options with a string `path`, or whose pattern
 * react-router cannot compile, is left out. The
 * result shares no array or route with the defaults or the configuration, a
 * caller may change it. Other keys are kept. It takes any value: Volto's
 * configuration type does not know these settings, and nothing checks the
 * project's configuration before this function.
 */
export function withDefaults(configured?: unknown): GlossarySettings {
  return withDefaultsOf(configured, routeSupport);
}
