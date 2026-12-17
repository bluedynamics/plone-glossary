// The data of a glossary's list view, for the browser. A resource route: the
// view requests `/@glossary-terms/<glossary path>` with a plain GET of
// `fetch` after a navigation to a glossary and for "Try again", and the
// server asks the backend for the glossary's `@glossary_terms` and
// `@tooltip_terms` with the reader's login. Its loader and its headers run
// on the server only, and React Router removes them, with the server
// modules they import, from the client build.
import config from '@plone/registry';
import { ploneClientContext } from '@plone/react-router/context';
import {
  data,
  type HeadersFunction,
  type LoaderFunctionArgs,
  type RouterContextProvider,
} from 'react-router';
import {
  loadGlossaryView,
  type GlossaryViewData,
} from '../server/glossaryView.server';
import { navrootOf } from '../server/navroot.server';
import { sessionOf } from '../server/session.server';

// An encoded slash in the splat arrives as a slash, a doubly encoded one
// too, so the splat alone cannot tell them from a path; see the terms route.
const ENCODED_SLASH = /%2f|%25/i;

// Every answer depends on the login cookie. The view requests the route only
// after a navigation or for "Try again", and a cached failure would defeat
// the retry, so no cache keeps an answer.
const HEADERS = { Vary: 'Cookie', 'Cache-Control': 'private, no-store' };

export async function loader({
  request,
  params,
  context,
}: LoaderFunctionArgs<RouterContextProvider>) {
  const splat = params['*'];
  const path = `/${splat ?? ''}`;
  const navroot = ENCODED_SLASH.test(new URL(request.url).pathname)
    ? null
    : navrootOf(splat);
  if (navroot === null) {
    const refused: GlossaryViewData = { path, session: null, status: 'failed' };
    return data(refused, { status: 404, headers: HEADERS });
  }
  let session: string | null = null;
  try {
    const cli = context.get(ploneClientContext);
    session = await sessionOf(cli.config.token);
    const answered = await loadGlossaryView(
      cli,
      navroot,
      config.settings.apiPath,
    );
    return data(answered, {
      status: answered.status === 'loaded' ? 200 : 502,
      headers: HEADERS,
    });
  } catch {
    const failed: GlossaryViewData = { path, session, status: 'failed' };
    return data(failed, { status: 502, headers: HEADERS });
  }
}

/**
 * The headers of the answer, as the loader set them: React Router's own data
 * request of the route takes a route's headers from this function alone.
 */
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;
