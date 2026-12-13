// The text runs of Aurora's Plate renderer, with glossary tooltips: the leaf
// of the adapter's renderer plugin, and the component above the document
// that reads the page for all of its leaves.
import {
  createContext,
  useContext,
  useMemo,
  type ComponentType,
  type JSX,
  type ReactNode,
} from 'react';
import { useMatches, useRouteLoaderData } from 'react-router';
import config from '@plone/registry';
import type { RootLoaderData } from '@plone/types';
import type { TText } from 'platejs';
import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';
import {
  LocalizedGlossaryText,
  type GlossaryTriggerProps,
} from '@bluedynamics/plone-glossary-core/react';
import { getGlossarySettings } from '../settings';
import { getMatcher, useGlossaryItems } from './useGlossaryItems';

/** What every text run of a document needs of the page. */
interface DocumentGlossary {
  items: readonly GlossaryTerm[] | null;
  locale: string | undefined;
  caseSensitive: boolean;
  showTermHeading: boolean;
  TriggerComponent: ComponentType<GlossaryTriggerProps> | undefined;
}

/** `null` where the runs stay as Plate renders them. */
const DocumentGlossaryContext = createContext<DocumentGlossary | null>(null);

/**
 * The ids of Aurora's content routes, the pages of the public layout that
 * render the content, and the slot of the terms' loader with it. Aurora's
 * own layout tells a content page by them.
 */
const CONTENT_ROUTES = ['content', 'content-index'];

/**
 * Reads the page once for all the runs of the document below it: the terms
 * that it may show, the locale of the root loader, the settings, and the
 * registered trigger. Plate renders it above the document, as the plugin's
 * `aboveEditable`. Outside the content routes, as in the CMS UI, whose
 * translation form renders a document too, it gives the runs nothing, in
 * every render: the loader of the terms clears them only after the first
 * commit of such a page.
 */
export function GlossaryDocument({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const items = useGlossaryItems();
  const locale = useRouteLoaderData<RootLoaderData>('root')?.locale;
  const onContent = useMatches().some(({ id }) => CONTENT_ROUTES.includes(id));
  const { caseSensitive, mentionTermInTooltip } = getGlossarySettings();
  const TriggerComponent = config.getComponent('GlossaryTrigger').component as
    | ComponentType<GlossaryTriggerProps>
    | undefined;
  const glossary = useMemo(
    () =>
      onContent
        ? {
            items,
            locale,
            caseSensitive,
            // The setting `mentionTermInTooltip` becomes the trigger's
            // prop `showTermHeading`, named for what the trigger does.
            showTermHeading: mentionTermInTooltip,
            TriggerComponent,
          }
        : null,
    [
      onContent,
      items,
      locale,
      caseSensitive,
      mentionTermInTooltip,
      TriggerComponent,
    ],
  );
  return (
    <DocumentGlossaryContext.Provider value={glossary}>
      {children}
    </DocumentGlossaryContext.Provider>
  );
}

/** The props of a leaf that the static renderer passes and the leaf reads. */
export interface GlossaryLeafProps {
  /** The run, with the decoration's mark. */
  leaf: TText;
  /** Plate's rendering of the run's text. */
  children?: ReactNode;
}

/**
 * A text run with glossary tooltips: its text in the wrapper of the core's
 * text view, the same element on the server and in the browser, with and
 * without terms. It renders in place of Plate's string of the run, so the
 * elements of the marks and of the link stay around it. An empty run, a run
 * of whitespace, and a run outside a content page get their children as
 * Plate renders them.
 */
export function GlossaryLeaf({ leaf, children }: GlossaryLeafProps): ReactNode {
  const glossary = useContext(DocumentGlossaryContext);
  if (glossary === null || leaf.text.trim() === '') return children;
  return (
    <LocalizedGlossaryText
      text={leaf.text}
      items={glossary.items}
      getMatcher={getMatcher}
      caseSensitive={glossary.caseSensitive}
      showTermHeading={glossary.showTermHeading}
      locale={glossary.locale}
      TriggerComponent={glossary.TriggerComponent}
    />
  );
}
