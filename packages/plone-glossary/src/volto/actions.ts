import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';

/*
 * Every request carries a mark of its own, a fresh object. Volto's API
 * middleware passes it on to the pending action and to the answer, and a
 * reducer accepts only the answer that carries the mark of its latest
 * request. The marks are compared by identity; two marks are equal by
 * value, so two actions for the same key still compare equal.
 */

/*
 * Requests of a logged-in reader bypass caches. The backend may let caches
 * keep its answers for everyone (collective.glossary 3.1.0 with
 * plone.app.caching: public, ten seconds in the browser, five minutes in a
 * proxy), without telling the answers of logged-in readers apart. From 3.2.0
 * on, it keeps those answers private, but a proxy may still answer a login
 * without an Authorization header with the answer for everyone. An editor
 * must see their own change, and terms of a logged-in session must not come
 * back from a cache after the logout. Such a request therefore carries a
 * query parameter whose value changes with every request; a request without
 * a login carries none and is cached as the backend decides. A request
 * header would need a CORS preflight on every site whose API has an origin
 * of its own, and each such site's policy would have to allow it; Plone has
 * no policy of its own, and the development policy plone.volto.cors does
 * not allow it.
 * The parameter goes into the path: for a list of requests Volto uses the
 * list's `params` and ignores those of the items.
 */
const BYPASS_PARAMETER = 'glossary-uncached';

/** The cookies that log a request in: Volto's `auth_token`, Plone's `__ac`. */
const LOGIN_COOKIE = /(?:^|;)\s*(?:auth_token|__ac)=/;

let bypassCount = 0;

/**
 * Whether the browser holds a cookie that logs requests in. The cookies and
 * a tab's store can differ: after a login in another tab, or where the
 * frontend and the backend share an origin and `@login` sets `__ac`, which
 * alone logs a REST request in. Without a document, as on the server, or
 * when the browser blocks reading the cookies, the access throws and there
 * is none.
 */
function hasLoginCookie(): boolean {
  try {
    return LOGIN_COOKIE.test(document.cookie);
  } catch {
    return false;
  }
}

/**
 * The path of one request for terms: with the bypass parameter when the
 * reader is logged in, that is when the store has a token (`session`) or the
 * browser has a login cookie. The value is a time and a counter, unique for
 * each request and free of anything about the reader.
 */
function termsPath(path: string, loggedIn: boolean): string {
  if (!loggedIn) return path;
  bypassCount += 1;
  return `${path}?${BYPASS_PARAMETER}=${Date.now().toString(36)}.${bypassCount}`;
}

const isLoggedIn = (session: string | undefined) =>
  session !== undefined || hasLoginCookie();

/**
 * `session`: the session the terms are requested for, see `sessionOf`;
 * `undefined` for a reader who is not logged in.
 */
export function getTooltipTerms(navroot: string, session?: string) {
  return {
    type: GET_GLOSSARY_TOOLTIP_TERMS,
    navroot,
    session,
    mark: {},
    request: {
      op: 'get',
      path: termsPath(`${navroot}/@tooltip_terms`, isLoggedIn(session)),
    },
  };
}

/**
 * One load of the glossary view, two requests: `@glossary_terms` for the
 * letters, titles, variants and addresses of the terms, and `@tooltip_terms`
 * of the same glossary for the definitions, which the backend's output
 * filter has passed. `definition` of `@glossary_terms` is the stored input,
 * unfiltered, and is never used. Volto's API middleware runs both together
 * and answers with both results, in this order, or fails when either fails.
 */
export function getGlossaryTerms(path: string, session?: string) {
  const loggedIn = isLoggedIn(session);
  return {
    type: GET_GLOSSARY_TERMS,
    path,
    session,
    mark: {},
    request: [
      { op: 'get', path: termsPath(`${path}/@glossary_terms`, loggedIn) },
      { op: 'get', path: termsPath(`${path}/@tooltip_terms`, loggedIn) },
    ],
  };
}
