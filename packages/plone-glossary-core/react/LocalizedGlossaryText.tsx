import { useMemo, type ComponentType, type JSX, type ReactNode } from 'react';
import { I18nProvider } from 'react-aria-components';
import type { GlossaryTerm, Matcher } from '../core';
import { GlossaryTextView } from './GlossaryTextView';
import type { GlossaryTriggerProps } from './GlossaryTrigger';

/**
 * react-aria's `I18nProvider`, typed as it behaves: it takes a `locale` of
 * `undefined` as no locale and uses its default locale then, as when the
 * prop is left out. Its own type leaves `undefined` out under
 * `exactOptionalPropertyTypes`. A frontend without a locale, as in tests,
 * gets react-aria's default.
 */
const LocaleProvider = I18nProvider as ComponentType<{
  locale: string | undefined;
  children: ReactNode;
}>;

export interface LocalizedGlossaryTextProps {
  text: ReactNode;
  /** The terms to match, or `null` for plain text. */
  items: readonly GlossaryTerm[] | null;
  /** A matcher cache, such as the one `createMatcherCache` returns. */
  getMatcher: (
    items: readonly GlossaryTerm[],
    caseSensitive: boolean,
  ) => Matcher;
  caseSensitive: boolean;
  showTermHeading: boolean;
  /** The locale of the popover's content, or `undefined` for the default. */
  locale: string | undefined;
  TriggerComponent?: ComponentType<GlossaryTriggerProps> | undefined;
}

/**
 * Text with glossary tooltips in a locale. The same elements with and
 * without terms: React keeps the text view and its wrapper when the terms
 * arrive or go away, and changes only what lies inside the wrapper.
 */
export function LocalizedGlossaryText({
  text,
  items,
  getMatcher,
  caseSensitive,
  showTermHeading,
  locale,
  TriggerComponent,
}: LocalizedGlossaryTextProps): JSX.Element {
  const matcher = useMemo(
    () => (items ? getMatcher(items, caseSensitive) : null),
    [items, getMatcher, caseSensitive],
  );
  return (
    <LocaleProvider locale={locale}>
      <GlossaryTextView
        text={text}
        matcher={matcher}
        showTermHeading={showTermHeading}
        TriggerComponent={TriggerComponent}
      />
    </LocaleProvider>
  );
}
