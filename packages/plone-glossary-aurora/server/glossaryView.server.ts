import {
  glossaryGroupsOf,
  tooltipItemsOf,
  uncachedPath,
} from '@bluedynamics/plone-glossary-core/core';
import { apiRequest } from '@plone/client';
import type PloneClient from '@plone/client';
import { withAppURLs } from './appHTML.server';
import { reasonOf } from './reason.server';
import { sessionOf } from './session.server';

/**
 * What the glossary view shows: the groups of the glossary's entries, each
 * with the definitions that the backend's output filter passed, or the
 * failed state. `path` is the glossary's path in the app, `session` the
 * session the data was requested for. The browser reads `groups` only
 * through the core's `sectionsOf`.
 */
export type GlossaryViewData =
  | {
      path: string;
      session: string | null;
      status: 'loaded';
      groups: Record<string, unknown>;
    }
  | { path: string; session: string | null; status: 'failed' };

/** Whether `value` is an object whose `items` is an object or a list. */
function hasItems(value: unknown, list: boolean): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const items = (value as { items?: unknown }).items;
  return list
    ? Array.isArray(items)
    : typeof items === 'object' && items !== null && !Array.isArray(items);
}

/**
 * The glossary at the app path `path`: its entries by letter from
 * `@glossary_terms`, joined with the definitions from `@tooltip_terms`,
 * which the backend filtered. The `definition` of `@glossary_terms` is not
 * filtered and goes nowhere. Requests of a logged-in client bypass caches.
 * Never throws: a rejected request or an answer of another shape gives the
 * failed state.
 */
export async function loadGlossaryView(
  cli: Pick<PloneClient, 'config'>,
  path: string,
  apiPath: string,
): Promise<GlossaryViewData> {
  let session: string | null = null;
  const token = cli?.config?.token;
  const fail = (reason: string): GlossaryViewData => {
    console.error(
      `plone-glossary: no glossary for ${JSON.stringify(path)}: ${reason}`,
    );
    return { path, session, status: 'failed' };
  };
  try {
    session = await sessionOf(token);
    const base = path === '/' ? '' : path;
    const get = (endpoint: string) =>
      apiRequest('get', token ? uncachedPath(endpoint) : endpoint, {
        config: cli.config,
      });
    const [terms, tooltips] = await Promise.all([
      get(`${base}/@glossary_terms`),
      get(`${base}/@tooltip_terms`),
    ]);
    if (!hasItems(terms.data, false) || !hasItems(tooltips.data, true)) {
      return fail('the answers of the backend hold no list of items');
    }
    return {
      path,
      session,
      status: 'loaded',
      groups: glossaryGroupsOf(terms.data, {
        items: withAppURLs(tooltipItemsOf(tooltips.data), apiPath),
      }),
    };
  } catch (error) {
    return fail(reasonOf(error, token));
  }
}
