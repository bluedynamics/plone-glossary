import { createElement, Fragment, type ReactNode } from 'react';
import {
  createRoutesStub,
  Outlet,
  useFetcher,
  useLocation,
  useNavigate,
  useRevalidator,
  useRouteLoaderData,
  useSubmit,
  type NavigateFunction,
} from 'react-router';
import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';
import { useGlossaryItems } from './useGlossaryItems';

/** The terms of the fixture. */
export const ITEMS: GlossaryTerm[] = [
  { term: 'Climate', definition: ['<p>The weather over a long time.</p>'] },
];

/** Content whose navigation root is `navroot`, an app path, `''` for the site root. */
export function contentIn(navroot: unknown) {
  return {
    '@id': '/page',
    '@components': {
      navroot: { '@id': '/page/@navroot', navroot: { '@id': navroot } },
    },
  };
}

/**
 * The content of a path in the fixture: `/en` and `/de` are navigation
 * roots, every other path belongs to the site root, whose `@id` Aurora
 * turns into `''`.
 */
export function fixtureContent(pathname: string) {
  const first = pathname.split('/')[1];
  return contentIn(first === 'en' || first === 'de' ? `/${first}` : '');
}

/** What the root loader of the stub answers. It reads this on each run. */
export interface Page {
  /** The session marker, `glossarySession` of the root loader data. */
  session: string | null;
  /** The content at a path, `undefined` for a page without content. */
  content: (pathname: string) => unknown;
}

/** What a test can do in the stub's page. */
export interface Controls {
  navigate: NavigateFunction;
  /** Submits to the page's own action, a navigation that stays on the page. */
  submitPage: () => Promise<void>;
  /** Submits to another route's action with a fetcher, as Aurora's toolbar does. */
  submitFetcher: () => Promise<void>;
  /** Loads the data of the page again, as `useRevalidator` does. */
  revalidate: () => Promise<void>;
}

/** One render of `ItemsProbe`: the location, the marker, and the items. */
export interface ProbeRender {
  pathname: string;
  session: unknown;
  items: readonly GlossaryTerm[] | null;
}

/** Records what `useGlossaryItems` gives in each render and shows it. */
export function ItemsProbe({ log }: { log: ProbeRender[] }) {
  const items = useGlossaryItems();
  const data = useRouteLoaderData('root') as
    | { glossarySession?: unknown }
    | undefined;
  const { pathname } = useLocation();
  log.push({ pathname, session: data?.glossarySession, items });
  return createElement(
    'p',
    { 'data-testid': 'items' },
    items === null ? 'no terms' : items.map((item) => item.term).join(', '),
  );
}

/**
 * A React Router stub of an Aurora app: a root route of the id `root`, whose
 * loader yields the content, the session marker, and the locale; the public
 * pages, which render their content and `children`; `/edit`, a page outside
 * the public layout, which renders neither; and `/write`, an action. The root
 * route renders `rootChildren` on every page and has an error boundary.
 */
export function stubApp(
  page: Page,
  children: ReactNode,
  rootChildren: ReactNode = null,
) {
  const controls = {} as Controls;
  const actions: string[] = [];

  function Controller() {
    controls.navigate = useNavigate();
    const submit = useSubmit();
    const fetcher = useFetcher();
    controls.submitPage = () => submit({ field: 'value' }, { method: 'post' });
    controls.submitFetcher = () =>
      fetcher.submit({ field: 'value' }, { method: 'post', action: '/write' });
    controls.revalidate = useRevalidator().revalidate;
    return null;
  }

  const Stub = createRoutesStub([
    {
      id: 'root',
      path: '/',
      loader: ({ request }) => ({
        content: page.content(new URL(request.url).pathname),
        glossarySession: page.session,
        locale: 'en',
      }),
      // Aurora loads its data with React Router's single fetch, which runs
      // every loader on every navigation, the root's included. The stub's
      // router would keep the root's data on a navigation below it.
      shouldRevalidate: () => true,
      Component: () =>
        createElement(Fragment, null, createElement(Outlet), rootChildren),
      ErrorBoundary: () => createElement('p', null, 'Error boundary'),
      HydrateFallback: () => null,
      children: [
        {
          path: 'write',
          action: ({ request }) => {
            actions.push(request.url);
            return null;
          },
        },
        {
          path: 'edit',
          Component: () =>
            createElement(
              Fragment,
              null,
              createElement('p', null, 'Edit form'),
              createElement(Controller),
            ),
        },
        {
          path: '*',
          action: ({ request }) => {
            actions.push(request.url);
            return null;
          },
          Component: () =>
            createElement(
              Fragment,
              null,
              createElement('p', null, 'Page content'),
              children,
              createElement(Controller),
            ),
        },
      ],
    },
  ]);
  return { Stub, controls, actions };
}

/** A request of the stubbed `fetch`, which the test answers. */
export interface TermsRequest {
  url: string;
  signal: AbortSignal | null | undefined;
  /** Answers with `body` as JSON and the status `status`. */
  answer: (body: unknown, status?: number) => void;
  /** Rejects, as `fetch` does on a network error. */
  fail: (error: unknown) => void;
}

/** The answer of the route for the request `url` in the session `session`. */
export function answerFor(url: string, session: string | null) {
  const { pathname } = new URL(url, 'http://localhost');
  return {
    path: pathname.slice('/@glossary-tooltip-terms'.length) || '/',
    session,
    items: ITEMS,
  };
}

/**
 * Stubs the global `fetch`. Each call is kept as a request; with `auto`,
 * each is answered at once with what `auto` gives for its URL.
 */
export function stubFetch(auto?: (url: string) => unknown) {
  const requests: TermsRequest[] = [];
  const fetch = vi.fn(
    (input: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const request: TermsRequest = {
          url: input,
          signal: init?.signal,
          answer: (body, status = 200) =>
            resolve(
              new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
              }),
            ),
          fail: reject,
        };
        requests.push(request);
        if (auto) request.answer(auto(input));
      }),
  );
  vi.stubGlobal('fetch', fetch);
  return { fetch, requests, urls: () => requests.map(({ url }) => url) };
}
