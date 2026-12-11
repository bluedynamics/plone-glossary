import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type JSX,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { sectionsOf } from '../core';
import { activeElement, documentBody } from './dom';

/** The user-visible strings of the glossary view, in the reader's language. */
export interface GlossaryViewStrings {
  alphabetNavigation: string;
  termsLoading: string;
  termsNotLoaded: string;
  termsLoaded: string;
  noTerms: string;
  tryAgain: string;
}

export interface GlossaryListViewProps {
  /** The groups to show, `{}` while none may be shown. */
  groups: Record<string, unknown>;
  /**
   * Whether terms of this glossary may be shown now. The focus follows the
   * hash again when this changes, so it follows a hash that names a letter
   * that arrives later only when this turns true in the same render in which
   * the groups arrive. A frontend that turns it true when the request starts
   * leaves a reader who follows an in-app link to a letter before the terms
   * are in at the top of the page, without the focus on the letter.
   */
  shown: boolean;
  /**
   * The state of the request. Between `onRetry` and its outcome, the frontend
   * passes `loaded: false` and `failed: false`; `failed` is true only together
   * with `loaded`; `loading` is true from the first render after `onRetry`
   * until the outcome. A frontend that keeps the failed answer until the new
   * one arrives and only toggles `loading` gets no "Loading" announcement, and
   * after a success no announcement and no focus move.
   */
  loaded: boolean;
  loading: boolean;
  failed: boolean;
  /** Requests the terms again; not called while `loading`. */
  onRetry: () => void;
  showAlphabetNavigation: boolean;
  strings: GlossaryViewStrings;
  /** The router's hash, with its `#`. */
  hash: string;
  /** How the router reached the current location. */
  navigationType: 'PUSH' | 'POP' | 'REPLACE';
  Link: ComponentType<{ to: string; children: ReactNode }>;
  /** Converts a URL for the app. It must not throw: it is called while the view renders. */
  toAppURL: (url: string) => string;
  /** Converts HTML for the app. It must not throw: it is called while the view renders. */
  toAppHTML: (html: string) => string;
}

/** The element id a location hash names, percent-decoded like the browser does. */
function idOfHash(hash: string): string {
  const fragment = hash.slice(1);
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Moves the keyboard and screen reader position to the letter heading that
 * `hash` names, if `glossary` holds it, and tells whether it did; any other
 * hash is left to the browser.
 */
function focusLetterOfHash(glossary: HTMLElement, hash: string) {
  const id = idOfHash(hash);
  const headings = glossary.querySelectorAll<HTMLElement>(
    '.glossary-letter > h2',
  );
  const heading = Array.from(headings).find((h) => h.id === id);
  heading?.focus();
  return !!heading;
}

/**
 * The list of a glossary page: the alphabet navigation, when
 * `showAlphabetNavigation`, and the section with the status, "Try again",
 * and the terms by letter, as siblings. The frontend passes the groups, the
 * state of their request, the router's hash and navigation type, its `Link`,
 * the conversion of backend URLs to app URLs, and the strings.
 */
export function GlossaryListView({
  groups,
  shown,
  loaded,
  loading,
  failed,
  onRetry,
  showAlphabetNavigation,
  strings,
  hash,
  navigationType,
  Link,
  toAppURL,
  toAppHTML,
}: GlossaryListViewProps): JSX.Element {
  // Read by the effect that follows the hash, which does not run again when
  // only the navigation type changes. Declared before that effect, so that
  // it holds the type of the location that the effect sees.
  const navigation = useRef(navigationType);
  useEffect(() => {
    navigation.current = navigationType;
  }, [navigationType]);

  // The section is always rendered, so React has set its ref when an effect
  // or a click handler runs. The listener and the timer keep the element they
  // were given: one that runs after the view unmounted reaches an element
  // that is no longer in the page, and focuses nothing.
  const glossaryRef = useRef<HTMLElement>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // The letter links stay native in-page links (hash, Back, new tab). The
  // focus follows the hash after the browser's own fragment navigation:
  // Firefox clears the focus while it navigates to a fragment, so a focus
  // set before, in the click handler, would be lost. This covers a letter
  // link, Back and Forward, and a page loaded with a hash. It runs again when
  // `shown` or the hash changes, so a hash that names a later loaded letter
  // counts only when `shown` turns true in the render in which the groups
  // arrive. A frontend that turns it true earlier, as the Volto adapter does
  // when the request starts, does not get the focus on the letter then.
  useEffect(() => {
    const glossary = glossaryRef.current as HTMLElement;
    const onHashChange = () => {
      focusLetterOfHash(glossary, window.location.hash);
    };
    // An in-app link to a letter (a push of the router) is the reader's own
    // navigation, but fires no hashchange, and the link may stay mounted in
    // a header or footer and keep the focus. At hydration and when the terms
    // arrive, the reader may already be elsewhere, for example in the search
    // field: take the focus only when nothing else has it. A hash change is
    // the reader's own navigation.
    const pushed =
      navigation.current === 'PUSH' && focusLetterOfHash(glossary, hash);
    // Read so that a definition in the list cannot replace them, see
    // `documentBody`.
    const active = activeElement();
    if (!pushed && (!active || active === documentBody())) {
      onHashChange();
    }
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      clearTimeout(focusTimer.current);
    };
  }, [shown, hash]);

  // A click on the letter whose hash is already in the URL changes nothing,
  // so no hashchange follows. The browser still navigates to the fragment,
  // Firefox in a task after the click, so the focus moves in a later task.
  // A click with another button or a modifier key opens the link elsewhere
  // (new tab or window, download) and leaves this page as it is.
  const onLetterClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const plain =
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey;
    if (plain && event.currentTarget.hash === window.location.hash) {
      const glossary = glossaryRef.current as HTMLElement;
      clearTimeout(focusTimer.current);
      focusTimer.current = setTimeout(() =>
        focusLetterOfHash(glossary, window.location.hash),
      );
    }
  };

  // "Try again" stays mounted and focused while the retry loads, so the
  // reader keeps the position; the outcome is announced, and after a success
  // the focus moves to the list.
  const [retrying, setRetrying] = useState(false);
  const [retried, setRetried] = useState(false);
  const retry = () => {
    if (loading) return;
    setRetrying(true);
    setRetried(false);
    onRetry();
  };

  // The letters in the order of the letter navigation, and the letters with
  // entries, each with its entries.
  const { letters, sections } = sectionsOf(groups);
  const matched = new Set(sections.map((section) => section.letter));
  // A failed load and an empty glossary look the same without a message.
  const empty = loaded && !failed && sections.length === 0;

  useEffect(() => {
    if (!retrying || !loaded) return;
    if (!failed) {
      const glossary = glossaryRef.current as HTMLElement;
      const heading = glossary.querySelector<HTMLElement>(
        '.glossary-letter > h2',
      );
      (heading ?? glossary).focus();
      setRetried(true);
    }
    setRetrying(false);
  }, [retrying, loaded, failed]);

  return (
    <>
      {showAlphabetNavigation && (
        <nav
          className="glossary-alphabet"
          aria-label={strings.alphabetNavigation}
        >
          {letters.map((letter) =>
            matched.has(letter) ? (
              <a
                key={letter}
                className="matched"
                href={`#glossary-letter-${letter}`}
                onClick={onLetterClick}
              >
                {letter}
              </a>
            ) : (
              <span key={letter} className="unmatched">
                {letter}
              </span>
            ),
          )}
        </nav>
      )}

      <section
        id="content-core"
        className="glossary"
        ref={glossaryRef}
        tabIndex={-1}
      >
        {/* Announced when it changes, for example after a retry. */}
        <div className="glossary-status" role="status">
          {retrying && loading && <p>{strings.termsLoading}</p>}
          {failed && <p>{strings.termsNotLoaded}</p>}
          {retried && loaded && !failed && <p>{strings.termsLoaded}</p>}
          {empty && <p>{strings.noTerms}</p>}
        </div>
        {(failed || retrying) && (
          <button
            type="button"
            className="glossary-retry"
            aria-disabled={loading || undefined}
            onClick={retry}
          >
            {strings.tryAgain}
          </button>
        )}
        {sections.map(({ letter, entries }) => (
          <div key={letter} className="glossary-letter">
            <h2 id={`glossary-letter-${letter}`} tabIndex={-1}>
              {letter}
            </h2>
            {entries.map((entry, index) => {
              const { id, variants, definitions } = entry;
              return (
                <article className="term" key={id ?? `entry-${index}`}>
                  <h3>
                    {id ? (
                      <Link to={toAppURL(id)}>{entry.title}</Link>
                    ) : (
                      entry.title
                    )}
                    {variants.length > 0 && (
                      <span className="variants"> {variants.join(', ')}</span>
                    )}
                  </h3>
                  {/* Only HTML that the backend's output filter passed:
                      the definitions of `@tooltip_terms`, see `GlossaryEntry`. */}
                  {definitions.length > 1 ? (
                    <div className="definition">
                      <ol>
                        {definitions.map((definition, position) => (
                          <li
                            // Definitions have no identity of their own and
                            // keep their order.
                            // eslint-disable-next-line react/no-array-index-key
                            key={position}
                            dangerouslySetInnerHTML={{
                              __html: toAppHTML(definition),
                            }}
                          />
                        ))}
                      </ol>
                    </div>
                  ) : (
                    <div
                      className="definition"
                      dangerouslySetInnerHTML={{
                        __html: toAppHTML(definitions[0] ?? ''),
                      }}
                    />
                  )}
                </article>
              );
            })}
          </div>
        ))}
      </section>
    </>
  );
}
