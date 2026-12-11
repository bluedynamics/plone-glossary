import {
  useContext,
  type ComponentType,
  type JSX,
  type ReactNode,
} from 'react';
import { ReactReduxContext, useSelector } from 'react-redux';
import config from '@plone/volto/registry';
import { mayShow } from '@bluedynamics/plone-glossary-core/core';
import {
  GlossaryTextView,
  LocalizedGlossaryText,
  type GlossaryTriggerProps,
} from '@bluedynamics/plone-glossary-core/react';
import { getMatcher } from './matcherCache';
import { isTooltipRoute } from './routes';
import { getNavroot, type StoreState } from './selectors';
import { sessionOf } from './session';
import { getGlossarySettings } from './settings';
import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';

export interface GlossaryTextProps {
  /**
   * The text. A string gets tooltips, inside the wrapper
   * `span.glossary-text`. `null`, `undefined`, `true` and `false`, which
   * React renders as nothing, get the empty wrapper, as the empty string
   * does. Any other value passes through unchanged, without a wrapper.
   */
  text: ReactNode;
}

/**
 * The terms the text gets tooltips from, or `null`: on a tooltip route, once
 * the terms of the content's navigation root are loaded, and only if they
 * may be shown to the current session: terms requested in a logged-in
 * session only to that session, terms requested without a login to every
 * session. While they apply it returns
 * the same array, so a change of the content or the route that leaves them
 * as they are re-renders no text.
 */
function selectItems(state: StoreState): GlossaryTerm[] | null {
  const terms = state.glossaryTooltipTerms;
  if (!terms?.loaded || !mayShow(terms.session, sessionOf(state))) return null;
  const pathname = state.router?.location?.pathname ?? '';
  return isTooltipRoute(pathname, getGlossarySettings().tooltipRoutes) &&
    terms.navroot === getNavroot(state.content?.data)
    ? terms.items
    : null;
}

const selectLocale = (state: StoreState) => state.intl?.locale;

/**
 * Text with glossary tooltips. Renders plain text unless the route gets
 * tooltips and the terms of the current navigation root are loaded.
 * Without a Redux store, as in volto-slate's `serializeNodesToHtml`, there
 * are no terms and the text is plain.
 */
export default function GlossaryText({ text }: GlossaryTextProps): JSX.Element {
  return useContext(ReactReduxContext) ? (
    <ConnectedGlossaryText text={text} />
  ) : (
    <GlossaryTextView text={text} matcher={null} />
  );
}

function ConnectedGlossaryText({ text }: GlossaryTextProps): JSX.Element {
  const items = useSelector(selectItems);
  const locale = useSelector(selectLocale);

  const settings = getGlossarySettings();

  const TriggerComponent = config.getComponent('GlossaryTrigger')?.component as
    | ComponentType<GlossaryTriggerProps>
    | undefined;

  return (
    <LocalizedGlossaryText
      text={text}
      items={items}
      getMatcher={getMatcher}
      caseSensitive={settings.caseSensitive}
      // The setting `mentionTermInTooltip` becomes the trigger's public
      // prop `showTermHeading`, named for what the trigger does with it.
      showTermHeading={settings.mentionTermInTooltip}
      locale={locale}
      TriggerComponent={TriggerComponent}
    />
  );
}
