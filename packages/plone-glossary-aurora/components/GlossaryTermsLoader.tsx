// The loader of the tooltip terms in the browser, a component of Aurora's
// slot above the content, which renders on the public pages only.
import { useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useRouteLoaderData } from 'react-router';
import { uncachedPath } from '@bluedynamics/plone-glossary-core/core';
import { ActivationContext } from '@bluedynamics/plone-glossary-core/react';
import type { TermsAnswer } from '../routes/tooltipTerms';
import { getGlossarySettings } from '../settings';
import { useGlossaryPage } from './page';
import { publishTerms, type LoadedTerms } from './termsStore';

/** The path of the adapter's resource route of the terms. */
const TERMS_ROUTE = '/@glossary-tooltip-terms';

/** Whether `value` has the shape of the route's answer. */
function isAnswer(value: unknown): value is TermsAnswer {
  if (typeof value !== 'object' || value === null) return false;
  const { path, session, items } = value as Record<string, unknown>;
  return (
    typeof path === 'string' &&
    (session === null || typeof session === 'string') &&
    Array.isArray(items)
  );
}

/**
 * Requests the terms of `navroot` from the adapter's route, `null` when the
 * request fails, or its answer is not the terms of `navroot`. It never
 * throws: a failure leaves the page without tooltips.
 *
 * It uses `fetch`, not a fetcher of React Router: a fetcher whose request
 * fails, as when Aurora's middleware answers with an error before the
 * route's loader runs, renders the route's error boundary in place of the
 * page. The address without `.data` is the route itself, which answers JSON.
 */
async function requestTerms(
  navroot: string,
  session: string | undefined,
  signal: AbortSignal,
): Promise<LoadedTerms | null> {
  const path = `${TERMS_ROUTE}${navroot === '/' ? '' : navroot}`;
  try {
    // With a login, every request has an address of its own, so that no
    // cache between the browser and Aurora answers it.
    const response = await fetch(
      session === undefined ? path : uncachedPath(path),
      { signal },
    );
    if (!response.ok) return null;
    const answer: unknown = await response.json();
    return isAnswer(answer) && answer.path === navroot
      ? {
          path: answer.path,
          session: answer.session ?? undefined,
          items: answer.items,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * How often React Router has loaded the page's data again without a
 * navigation: after a fetcher's submission, such as a write from Aurora's
 * toolbar, and after a call of `revalidate`. A fetcher of the terms would
 * have been loaded again then, and so are the terms. The root loader's data
 * is a new object after each load, and the location keeps its key.
 *
 * A form's submission that navigates gives the location a new key, like any
 * navigation, so it is not counted: React Router renders its states in
 * transitions, which may skip the state of the submission.
 */
function useRevalidations(): number {
  const data: unknown = useRouteLoaderData('root');
  const { key } = useLocation();
  const [seen, setSeen] = useState({ data, key, count: 0 });
  if (seen.data !== data || seen.key !== key) {
    setSeen({
      data,
      key,
      count: seen.key === key ? seen.count + 1 : seen.count,
    });
  }
  return seen.count;
}

/**
 * Loads the tooltip terms of the page's navigation root after hydration,
 * once for each navigation root and session marker, again when React Router
 * loads the page's data again without a navigation, as after a fetcher's
 * write, and only on a tooltip route. A failed request is not repeated.
 * Only the answer of the latest request counts. It keeps the terms in the
 * store of the loaded terms, and clears the store when it unmounts, so that
 * a page outside the public layout shows none. It also configures the
 * activation of the occurrences. Renders nothing.
 */
export default function GlossaryTermsLoader(): null {
  const registry = useContext(ActivationContext);
  const { matchOnlyFirstOccurrence, tooltipRootSelector } =
    getGlossarySettings();
  useEffect(() => {
    registry.configure({ matchOnlyFirstOccurrence, tooltipRootSelector });
  }, [registry, matchOnlyFirstOccurrence, tooltipRootSelector]);

  const { navroot, session, tooltips } = useGlossaryPage();
  const revalidations = useRevalidations();
  // What was requested last: the navigation root, the marker, and the
  // number of revalidations.
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!tooltips || navroot === null) return;
    const key = JSON.stringify([navroot, session ?? null, revalidations]);
    if (requested.current === key) return;
    requested.current = key;
    const controller = new AbortController();
    let finished = false;
    void requestTerms(navroot, session, controller.signal).then((terms) => {
      finished = true;
      if (terms && !controller.signal.aborted) publishTerms(terms);
    });
    return () => {
      controller.abort();
      // A request that did not finish is made again when the page asks for
      // the same terms once more, as StrictMode's second run of the effect.
      if (!finished) requested.current = null;
    };
  }, [tooltips, navroot, session, revalidations]);

  useEffect(() => () => publishTerms(null), []);

  return null;
}
