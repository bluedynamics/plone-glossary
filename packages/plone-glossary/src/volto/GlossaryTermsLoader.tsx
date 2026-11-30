import { useContext, useEffect } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { ActivationContext } from '../react';
import { getTooltipTerms } from './actions';
import { isTooltipRoute } from './routes';
import { getNavroot, needsReload, sessionOf } from './selectors';
import { getGlossarySettings } from './settings';
import type { TooltipTermsState } from './reducers';

export interface GlossaryTermsLoaderProps {
  content?: unknown;
  pathname: string;
}

type State = {
  userSession?: { token?: string | null };
  glossaryTooltipTerms?: TooltipTermsState;
};

/**
 * App extra: loads the tooltip terms of the navigation root of the current
 * content, and loads them again after content was written in this browser.
 * It also configures the activation of the occurrences. Renders nothing.
 */
export default function GlossaryTermsLoader({
  content,
  pathname,
}: GlossaryTermsLoaderProps): null {
  const dispatch = useDispatch();
  const store = useStore<State>();
  const loadedNavroot = useSelector(
    (state: State) => state.glossaryTooltipTerms?.navroot ?? null,
  );
  const reload = useSelector((state: State) =>
    needsReload(state.glossaryTooltipTerms),
  );
  const session = useSelector(sessionOf);
  const registry = useContext(ActivationContext);
  const { tooltipRoutes, matchOnlyFirstOccurrence, tooltipRootSelector } =
    getGlossarySettings();

  useEffect(() => {
    registry.configure({
      firstOnly: matchOnlyFirstOccurrence,
      rootSelector: tooltipRootSelector,
    });
  }, [registry, matchOnlyFirstOccurrence, tooltipRootSelector]);

  // No content yet: nothing to load, not even the site root.
  const navroot = content == null ? null : getNavroot(content);
  const wanted = isTooltipRoute(pathname, tooltipRoutes);
  useEffect(() => {
    // The store, not the value of the last render: a request started since
    // (by a second loader, or by StrictMode running this effect twice) has
    // already set the navigation root and the session it loads, and cleared
    // the stale flag.
    const state = store.getState();
    const terms = state.glossaryTooltipTerms;
    const current = sessionOf(state);
    if (
      wanted &&
      navroot !== null &&
      (navroot !== (terms?.navroot ?? null) ||
        terms?.requested !== current ||
        needsReload(terms))
    ) {
      dispatch(getTooltipTerms(navroot, current));
    }
  }, [wanted, navroot, loadedNavroot, session, reload, dispatch, store]);

  return null;
}
