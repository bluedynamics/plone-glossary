import { useEffect } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { Link, useHistory, useLocation } from 'react-router-dom';
import { useIntl } from 'react-intl';
import {
  flattenHTMLToAppURL,
  flattenToAppURL,
} from '@plone/volto/helpers/Url/Url';

import { mayShow } from '@bluedynamics/plone-glossary-core/core';
import { GlossaryListView } from '@bluedynamics/plone-glossary-core/react';
import { getGlossaryTerms } from '../actions';
import messages from '../messages';
import { glossaryPath, needsReload, type StoreState } from '../selectors';
import { sessionOf } from '../session';
import { getGlossarySettings } from '../settings';

interface GlossaryViewProps {
  content: { '@id'?: string; title?: string; description?: string };
  location: { pathname: string };
}

/**
 * The glossary page. The terms come from the store, where the server load
 * puts them. In the browser the view loads them when the store has none for
 * this path, and again after content was written in this browser. A load
 * requests the terms and their filtered definitions, see `getGlossaryTerms`.
 */
export default function GlossaryView({ content, location }: GlossaryViewProps) {
  const intl = useIntl();
  const dispatch = useDispatch();
  const path = glossaryPath(content, location.pathname);
  const state = useSelector((s: StoreState) => s.glossaryTerms);
  const session = useSelector(sessionOf);
  // Terms of another logged-in session count as missing: they are shown to
  // no other session. Terms requested without a login count for every one.
  const present =
    !!state && state.path === path && mayShow(state.session, session);
  const reload = needsReload(state);
  const store = useStore<StoreState>();

  // The store, not the value of the last render: a request started since
  // (StrictMode runs this effect twice) has already set the path and the
  // session it loads, and cleared the stale flag.
  useEffect(() => {
    const current = store.getState();
    const terms = current.glossaryTerms;
    const forSession = sessionOf(current);
    if (
      !terms ||
      terms.path !== path ||
      terms.session !== forSession ||
      needsReload(terms)
    ) {
      dispatch(getGlossaryTerms(path, forSession));
    }
  }, [present, session, reload, path, dispatch, store]);

  // The list with its letter navigation, focus, and retry comes from the
  // core. It gets the terms only while they may be shown, the router's hash
  // and the action that reached it, react-router's `Link`, Volto's
  // conversion of backend URLs to app URLs, and the strings.
  const history = useHistory();
  const { hash } = useLocation();
  const { showAlphabetNavigation } = getGlossarySettings();
  const loaded = present && !!state?.loaded;
  const loading = present && !!state?.loading;
  const failed = loaded && !!state?.error;
  const strings = {
    alphabetNavigation: intl.formatMessage(messages.alphabetNavigation),
    termsLoading: intl.formatMessage(messages.termsLoading),
    termsNotLoaded: intl.formatMessage(messages.termsNotLoaded),
    termsLoaded: intl.formatMessage(messages.termsLoaded),
    noTerms: intl.formatMessage(messages.noTerms),
    tryAgain: intl.formatMessage(messages.tryAgain),
  };

  return (
    <div className="ui container view-wrapper glossary-view">
      <article id="content">
        <header>
          <h1 className="documentFirstHeading">{content.title}</h1>
          {content.description && (
            <p className="documentDescription">{content.description}</p>
          )}
        </header>

        <GlossaryListView
          groups={present && state ? state.items : {}}
          shown={present}
          loaded={loaded}
          loading={loading}
          failed={failed}
          onRetry={() => dispatch(getGlossaryTerms(path, session))}
          showAlphabetNavigation={showAlphabetNavigation}
          strings={strings}
          hash={hash}
          navigationType={history.action}
          Link={Link}
          toAppURL={flattenToAppURL}
          toAppHTML={flattenHTMLToAppURL}
        />
      </article>
    </div>
  );
}
