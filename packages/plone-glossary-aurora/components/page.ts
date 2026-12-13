// What the loader and the renderer read of the page: the navigation root of
// its content and its session marker, both from the data of Aurora's root
// loader, and whether its path is a tooltip route.
import type { RootLoaderData } from '@plone/types';
import { useLocation, useRouteLoaderData } from 'react-router';
import { getGlossarySettings, isTooltipRoute } from '../settings';

interface ContentWithNavroot {
  '@components'?: { navroot?: { navroot?: { '@id'?: unknown } } };
}

/**
 * The navigation root of `content`, an app path, `/` for the site root, whose
 * `@id` Aurora turns into `''`. `null` without content, and for content whose
 * navigation root has no `@id` that is a path of the app.
 */
export function contentNavroot(content: unknown): string | null {
  if (typeof content !== 'object' || content === null) return null;
  const id = (content as ContentWithNavroot)['@components']?.navroot?.navroot?.[
    '@id'
  ];
  if (id === '') return '/';
  return typeof id === 'string' && id.startsWith('/') ? id : null;
}

/** The page, as the glossary sees it. */
export interface GlossaryPage {
  /** The navigation root of the content, `null` without one. */
  navroot: string | null;
  /** The session marker, `undefined` without a login, as `mayShow` takes it. */
  session: string | undefined;
  /** Whether the path is a tooltip route. */
  tooltips: boolean;
}

/** The page of the current location and root loader data. */
export function useGlossaryPage(): GlossaryPage {
  const data = useRouteLoaderData<RootLoaderData>('root');
  const { pathname } = useLocation();
  return {
    navroot: contentNavroot(data?.content),
    session: data?.glossarySession ?? undefined,
    tooltips: isTooltipRoute(pathname, getGlossarySettings().tooltipRoutes),
  };
}
