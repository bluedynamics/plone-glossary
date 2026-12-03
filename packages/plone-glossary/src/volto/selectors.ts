import { matchPath } from 'react-router';
import config from '@plone/volto/registry';
import { flattenToAppURL, getBaseUrl } from '@plone/volto/helpers/Url/Url';
import type { GlossaryTermsState, TooltipTermsState } from './reducers';

/**
 * The part of Volto's store that the package reads: its own two keys, and
 * the keys of Volto it reads.
 */
export interface StoreState {
  router?: { location?: { pathname?: string } };
  content?: { data?: unknown };
  intl?: { locale?: string };
  userSession?: { token?: string | null };
  glossaryTooltipTerms?: TooltipTermsState;
  glossaryTerms?: GlossaryTermsState;
}

interface ContentWithNavroot {
  '@id'?: unknown;
  '@components'?: { navroot?: { navroot?: { '@id'?: unknown } } };
}

interface ApiExpander {
  match?: unknown;
  GET_CONTENT?: unknown;
}

/**
 * Whether the project asks Volto to expand the navigation root when it
 * loads the content at `path`, matched as Volto matches `apiExpanders`.
 */
function expandsNavroot(path: string): boolean {
  const expanders = (config.settings.apiExpanders ?? []) as ApiExpander[];
  return expanders.some(
    (expander) =>
      !!matchPath(path, expander.match as string) &&
      ([] as unknown[]).concat(expander.GET_CONTENT ?? []).includes('navroot'),
  );
}

/**
 * The navigation root path of the content, '' for the site root, or `null`
 * while it is not known yet: the content names a navigation root
 * that is not expanded, and the project asks Volto to expand it. Volto
 * keeps the answer of a create request as the content until its own GET of
 * the new page, with the expanded navigation root, has loaded.
 */
export function getNavroot(content: unknown): string | null {
  const { '@id': path, '@components': components } =
    (content as ContentWithNavroot | null) ?? {};
  const navroot = components?.navroot;
  const id = navroot?.navroot?.['@id'];
  if (typeof id === 'string') return flattenToAppURL(id);
  if (
    navroot &&
    navroot.navroot === undefined &&
    typeof path === 'string' &&
    expandsNavroot(flattenToAppURL(path))
  ) {
    return null;
  }
  return '';
}

/**
 * The path of the glossary whose terms the glossary view shows, also the key
 * the terms are stored under: the content's `@id` relative to the app, or the
 * base URL of the location when the content has none. The content decides,
 * not the location: during navigation the location is already the next page
 * while the old content is still shown.
 */
export function glossaryPath(
  content: { '@id'?: string },
  pathname: string,
): string {
  return content['@id']
    ? flattenToAppURL(content['@id'])
    : getBaseUrl(pathname);
}

/**
 * Whether stored terms are out of date after a write and no request for them
 * is open, so they should be requested again.
 */
export function needsReload(
  terms: { stale?: true; loading: boolean } | undefined,
): boolean {
  return !!terms?.stale && !terms.loading;
}
