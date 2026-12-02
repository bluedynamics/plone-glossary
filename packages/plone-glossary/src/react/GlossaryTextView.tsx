import {
  useMemo,
  useRef,
  type ComponentType,
  type JSX,
  type ReactNode,
} from 'react';
import type { Matcher, Segment } from '../core';
import { useActivation } from './activation';
import { GlossaryTrigger, type GlossaryTriggerProps } from './GlossaryTrigger';
import { PlainText } from './PlainText';

/**
 * Options that the text view passes on to the trigger of every occurrence
 * as they are given: an option the caller leaves out stays out.
 */
type TriggerOptions = Pick<GlossaryTriggerProps, 'showTermHeading'>;

export interface GlossaryTextViewProps extends TriggerOptions {
  text: ReactNode;
  /** `null` switches the glossary off. */
  matcher: Matcher | null;
  /** Defaults to `GlossaryTrigger`, also when it is `undefined`. */
  TriggerComponent?: ComponentType<GlossaryTriggerProps> | undefined;
}

interface OccurrenceProps extends TriggerOptions {
  text: string;
  term: string;
  definitions: string[];
  TriggerComponent: ComponentType<GlossaryTriggerProps>;
}

/**
 * One matched term. The wrapper span is the same element in both states, it
 * holds the ref for `useActivation`.
 */
function Occurrence({
  text,
  term,
  definitions,
  TriggerComponent,
  ...options
}: OccurrenceProps): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  const active = useActivation(term, ref);
  return (
    <span
      ref={ref}
      className={
        active ? 'glossary-term glossary-term--active' : 'glossary-term'
      }
    >
      {active ? (
        <TriggerComponent
          text={text}
          term={term}
          definitions={definitions}
          {...options}
        />
      ) : (
        <PlainText text={text} />
      )}
    </span>
  );
}

/**
 * A term segment with something to show. A matcher other than the one of
 * this package may hand out a term without definitions.
 */
function hasDefinitions(segment: Extract<Segment, { type: 'term' }>): boolean {
  return Array.isArray(segment.definitions) && segment.definitions.length > 0;
}

/**
 * Renders a text with its glossary occurrences. A string, also an empty
 * one, is rendered inside one wrapper, `span.glossary-text`: the same
 * element with and without a matcher, with and without occurrences, on the
 * server and in the browser. Every node the view adds, removes or replaces
 * after its first render lies inside the wrapper, never among the caller's
 * own nodes. A script that rewrites the caller's element takes the wrapper
 * out of the page; React then updates the detached wrapper without an
 * error, and the text the script left has no tooltips. Only when the caller
 * removes the text and keeps that element does React fail, as it removes
 * the wrapper from an element that no longer holds it (a documented limit).
 * Text that is not a string passes through unchanged, without a wrapper.
 * Without a matcher the text is plain, and so is a term without definitions.
 */
export function GlossaryTextView({
  text,
  matcher,
  TriggerComponent = GlossaryTrigger,
  ...options
}: GlossaryTextViewProps): JSX.Element {
  const segments = useMemo(
    () => (matcher && typeof text === 'string' ? matcher.match(text) : null),
    [matcher, text],
  );

  if (typeof text !== 'string') return <>{text}</>;
  return (
    <span className="glossary-text">
      {segments === null ? (
        <PlainText text={text} />
      ) : (
        segments.map((segment, index) =>
          segment.type === 'text' || !hasDefinitions(segment) ? (
            // Segments have no identity of their own and never reorder.
            // eslint-disable-next-line react/no-array-index-key
            <PlainText key={index} text={segment.text} />
          ) : (
            <Occurrence
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              text={segment.text}
              term={segment.key}
              definitions={segment.definitions}
              TriggerComponent={TriggerComponent}
              {...options}
            />
          ),
        )
      )}
    </span>
  );
}
