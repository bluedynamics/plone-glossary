import { flattenToAppURL } from '@plone/volto/helpers/Url/Url';

/** The navigation root path of the content, or '' for the site root. */
export function getNavroot(content: unknown): string {
  const id = (
    content as {
      '@components'?: { navroot?: { navroot?: { '@id'?: string } } };
    } | null
  )?.['@components']?.navroot?.navroot?.['@id'];
  return typeof id === 'string' ? flattenToAppURL(id) : '';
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
