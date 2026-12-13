// The terms of a navigation root, for the glossary's tooltips. A resource
// route: the adapter's loader in the browser requests
// `/@glossary-tooltip-terms/<path>` with a plain GET of `fetch`, which React
// Router answers with the loader's JSON and headers, and the server asks the
// backend for `<path>/@tooltip_terms` with the reader's login. Its loader and
// its headers run on the server only, and React Router removes them, with
// the server modules they import, from the client build.
import {
  tooltipItemsOf,
  uncachedPath,
  type GlossaryTerm,
} from '@bluedynamics/plone-glossary-core/core';
import { apiRequest } from '@plone/client';
import { ploneClientContext } from '@plone/react-router/context';
import config from '@plone/registry';
import {
  data,
  type HeadersFunction,
  type LoaderFunctionArgs,
  type RouterContextProvider,
} from 'react-router';
import { toAppHTML } from '../server/appHTML.server';
import { navrootOf } from '../server/navroot.server';
import { sessionOf } from '../server/session.server';

/** The answer of the route. */
export interface TermsAnswer {
  /** The content path that the request named, `/` for the site root. */
  path: string;
  /** The session the terms were requested for, `null` without a login. */
  session: string | null;
  /** The terms, with the addresses of the backend turned into the app's. */
  items: GlossaryTerm[];
}

// React Router turns an encoded slash in the splat into a slash, a doubly
// encoded one (`%252F`) too, so that the splat alone cannot tell them from a
// path. A request whose path holds either asks the backend for nothing.
const ENCODED_SLASH = /%2f|%25/i;

/** Whether an answer of `@tooltip_terms` holds a list of items. */
function hasItems(answer: unknown): boolean {
  return (
    typeof answer === 'object' &&
    answer !== null &&
    Array.isArray((answer as { items?: unknown }).items)
  );
}

/**
 * The items with every definition's addresses of the backend turned into
 * the app's. Items and definitions of another shape are passed on as they
 * are, for the matcher, which leaves them out.
 */
function withAppURLs(items: GlossaryTerm[], apiPath: string): GlossaryTerm[] {
  return items.map((item) =>
    item && Array.isArray(item.definition)
      ? {
          ...item,
          definition: item.definition.map((definition) =>
            typeof definition === 'string'
              ? toAppHTML(definition, apiPath)
              : definition,
          ),
        }
      : item,
  );
}

/** What the log says about a failure: never the token. */
function reasonOf(error: unknown, token: string | undefined): string {
  const reason =
    typeof error === 'object' && error !== null && 'status' in error
      ? `status ${String(error.status)}`
      : String(error);
  return token ? reason.split(token).join('[token]') : reason;
}

export async function loader({
  request,
  params,
  context,
}: LoaderFunctionArgs<RouterContextProvider>) {
  const splat = params['*'];
  const path = `/${splat ?? ''}`;
  // Every answer depends on the login cookie.
  const vary = { Vary: 'Cookie' };
  let session: string | null = null;
  let token: string | undefined;
  try {
    const cli = context.get(ploneClientContext);
    token = cli.config.token;
    session = await sessionOf(token);
    const navroot = ENCODED_SLASH.test(new URL(request.url).pathname)
      ? null
      : navrootOf(splat);
    if (navroot === null) {
      throw new Error('the path names no content');
    }
    const termsPath = `${navroot === '/' ? '' : navroot}/@tooltip_terms`;
    const answer = await apiRequest(
      'get',
      token ? uncachedPath(termsPath) : termsPath,
      { config: cli.config },
    );
    if (!hasItems(answer.data)) {
      throw new Error('the answer of the backend holds no list of terms');
    }
    const answered: TermsAnswer = {
      path,
      session,
      items: withAppURLs(tooltipItemsOf(answer.data), config.settings.apiPath),
    };
    return data(answered, {
      headers: {
        ...vary,
        // Terms of a logged-in reader are kept by no cache. Those of a reader
        // who is not logged in are kept as the backend allows.
        'Cache-Control': token
          ? 'private, no-store'
          : answer.headers['cache-control'] ?? 'no-store',
      },
    });
  } catch (error) {
    // The page stays readable, without tooltips: the answer has no terms
    // and is kept by no cache, and no error reaches the error boundary.
    console.error(
      `plone-glossary: no tooltip terms for ${JSON.stringify(path)}: ${reasonOf(error, token)}`,
    );
    const failed: TermsAnswer = { path, session, items: [] };
    return data(failed, {
      headers: { ...vary, 'Cache-Control': 'no-store' },
    });
  }
}

/**
 * The headers of the answer, as the loader set them. The browser's loader
 * requests the route itself, whose answer has the loader's headers without
 * this function. React Router's own data request of the route, to
 * `<path>.data`, which the package does not make, takes a route's headers
 * from this function alone: without it, that answer would keep none of the
 * loader's headers but `Set-Cookie`.
 */
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;
