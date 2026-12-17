// The state of the glossary view: the data of the root loader after a
// document request, and the answers of the route `@glossary-terms`, which the
// view requests from the browser after a navigation in the app, after a
// revalidation, when the session marker changes so that the data it has may
// not be shown, and for "Try again".
import { useEffect, useState } from 'react';
import { useRouteLoaderData } from 'react-router';
import type { RootLoaderData } from '@plone/types';
import { mayShow, uncachedPath } from '@bluedynamics/plone-glossary-core/core';
import type { GlossaryViewData } from '../server/glossaryView.server';
import { useGlossaryPage } from './page';
import { useRevalidations } from './useRevalidations';

/** The path of the adapter's resource route of the glossary view. */
const GLOSSARY_ROUTE = '/@glossary-terms';

/** What the view has of a glossary. */
interface Outcome {
  /** The glossary's path in the app, `null` for content without one. */
  path: string | null;
  /** The session the data was requested in, `undefined` without a login. */
  session: string | undefined;
  /** The groups of the glossary's entries, `null` after a failure. */
  groups: Record<string, unknown> | null;
}

/** A request of the route. */
interface Request {
  path: string | null;
  /** The session marker when the request started. */
  session: string | undefined;
  /** Whether the reader asked for it with "Try again". */
  retry: boolean;
}

interface ViewState {
  /** The glossary, the marker, and the revalidations the state is for. */
  path: string | null;
  session: string | undefined;
  revalidations: number;
  /** What the view has, kept until the answer of a request arrives. */
  outcome: Outcome | null;
  /** The latest request, `null` when its answer has arrived. */
  request: Request | null;
}

/** What the view passes to the core's `GlossaryListView`. */
export interface GlossaryViewState {
  groups: Record<string, unknown>;
  shown: boolean;
  loaded: boolean;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}

/** Whether `value` has the shape of the server's data of a glossary. */
function isViewData(value: unknown): value is GlossaryViewData {
  if (typeof value !== 'object' || value === null) return false;
  const { path, session, status, groups } = value as Record<string, unknown>;
  return (
    typeof path === 'string' &&
    (session === null || typeof session === 'string') &&
    (status === 'failed' ||
      (status === 'loaded' && typeof groups === 'object' && groups !== null))
  );
}

function outcomeOf(data: GlossaryViewData): Outcome {
  return {
    path: data.path,
    session: data.session ?? undefined,
    groups: data.status === 'loaded' ? data.groups : null,
  };
}

/**
 * The glossary's path in the app: the content's `@id`, which Aurora turns
 * into a path of the app, `/` for the site root. `null` when the `@id` is
 * no such path, as when the backend names another address than `apiPath`.
 */
function glossaryPathOf(id: unknown): string | null {
  return typeof id === 'string' && id.startsWith('/') ? id : null;
}

/** Whether `outcome` is of the glossary `path` and may be shown to `session`. */
function shows(
  outcome: Outcome | null,
  path: string | null,
  session: string | undefined,
): outcome is Outcome {
  return (
    outcome !== null &&
    outcome.path === path &&
    mayShow(outcome.session, session)
  );
}

/**
 * Requests the data of the glossary from the adapter's route, `null` when
 * the request fails, or its answer is not the data of the glossary. It never
 * throws. Without a path of the app there is nothing to request.
 *
 * It uses `fetch`, not a fetcher of React Router: a fetcher whose request
 * fails renders the route's error boundary in place of the page. The address
 * without `.data` is the route itself, which answers JSON.
 */
async function requestGlossary(
  { path, session }: Request,
  signal: AbortSignal,
): Promise<Outcome | null> {
  if (path === null) return null;
  const address = `${GLOSSARY_ROUTE}${path === '/' ? '' : path}`;
  try {
    // With a login, every request has an address of its own, so that no
    // cache between the browser and Aurora answers it.
    const response = await fetch(
      session === undefined ? address : uncachedPath(address),
      { signal },
    );
    if (!response.ok) return null;
    const answer: unknown = await response.json();
    return isViewData(answer) && answer.path === path
      ? outcomeOf(answer)
      : null;
  } catch {
    return null;
  }
}

/** The state after hydration or after the view was mounted by a navigation. */
function initialState(
  fromRoot: unknown,
  path: string | null,
  session: string | undefined,
  revalidations: number,
): ViewState {
  const outcome = isViewData(fromRoot) ? outcomeOf(fromRoot) : null;
  const shown = shows(outcome, path, session);
  return {
    path,
    session,
    revalidations,
    outcome: shown ? outcome : null,
    request: shown ? null : { path, session, retry: false },
  };
}

/**
 * The state after the glossary, the session marker, or the number of
 * revalidations changed. It keeps what it has until an answer arrives, and
 * requests the glossary for another glossary, after a revalidation, when it
 * has nothing that may be shown to the marker, and when the marker changes
 * while a request runs, whose answer would then not count.
 */
function followed(
  state: ViewState,
  path: string | null,
  session: string | undefined,
  revalidations: number,
): ViewState {
  const samePath = state.path === path;
  const request =
    !samePath ||
    revalidations !== state.revalidations ||
    !shows(state.outcome, path, session) ||
    (state.request !== null && state.session !== session)
      ? // A request that replaces the reader's "Try again" for the same
        // glossary still gives the outcome of that retry.
        { path, session, retry: samePath && state.request?.retry === true }
      : state.request;
  return { path, session, revalidations, outcome: state.outcome, request };
}

/**
 * The state of the glossary view of the page's glossary, per tab: the data
 * of the root loader, then the answers of the route. Only the answer of the
 * latest request counts, and only while the glossary and the marker are
 * those it was requested for; a request that no longer counts is aborted,
 * also when the view unmounts. A failure waits for "Try again".
 */
export function useGlossaryView(): GlossaryViewState {
  const root = useRouteLoaderData<RootLoaderData>('root');
  const path = glossaryPathOf(root?.content['@id']);
  const { session } = useGlossaryPage();
  const revalidations = useRevalidations();
  const [state, setState] = useState(() =>
    initialState(root?.glossaryView, path, session, revalidations),
  );

  // Adjusted while rendering, so that no render shows data of another
  // glossary or of another session.
  let current = state;
  if (
    state.path !== path ||
    state.session !== session ||
    state.revalidations !== revalidations
  ) {
    current = followed(state, path, session, revalidations);
    setState(current);
  }

  const { request } = current;
  useEffect(() => {
    if (request === null) return;
    const controller = new AbortController();
    void requestGlossary(request, controller.signal).then((answered) => {
      if (controller.signal.aborted) return;
      // An answer for another session than the one it was requested in, as
      // after a login as someone else in another tab, counts as a failure.
      const outcome =
        answered !== null && mayShow(answered.session, request.session)
          ? answered
          : { path: request.path, session: request.session, groups: null };
      // A request replaced since is aborted when React commits its
      // successor; until then, as while React Router's transition renders,
      // only the identity tells that this answer no longer counts.
      setState((latest) =>
        latest.request === request
          ? { ...latest, outcome, request: null }
          : latest,
      );
    });
    return () => controller.abort();
  }, [request]);

  const outcome = shows(current.outcome, path, session)
    ? current.outcome
    : null;
  // Between "Try again" and its outcome, the list shows neither the failure
  // nor the groups, by the contract of `GlossaryListView`.
  const loaded = outcome !== null && !request?.retry;
  return {
    groups: loaded && outcome.groups !== null ? outcome.groups : {},
    shown: outcome !== null,
    loaded,
    loading: request !== null,
    failed: loaded && outcome.groups === null,
    onRetry: () =>
      setState((latest) => ({
        ...latest,
        request: { path: latest.path, session: latest.session, retry: true },
      })),
  };
}
