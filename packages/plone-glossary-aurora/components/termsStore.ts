// The tooltip terms that the browser loaded last, for every text of the page.
// One store per tab: the loader publishes, the renderer's leaves read.
import { useSyncExternalStore } from 'react';
import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';

/** Terms of a navigation root, as they were loaded. */
export interface LoadedTerms {
  /** The navigation root they belong to, `/` for the site root. */
  path: string;
  /** The session they were requested in, `undefined` without a login. */
  session: string | undefined;
  items: readonly GlossaryTerm[];
}

let loaded: LoadedTerms | null = null;
const listeners = new Set<() => void>();

/** Keeps `terms` as the loaded terms, `null` for none, and tells the readers. */
export function publishTerms(terms: LoadedTerms | null): void {
  loaded = terms;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const current = () => loaded;
// The server has no loaded terms, and the hydrating render must render what
// the server rendered, even when an earlier page of the tab loaded terms.
const none = () => null;

/** The loaded terms; `null` on the server and in the hydrating render. */
export function useLoadedTerms(): LoadedTerms | null {
  return useSyncExternalStore(subscribe, current, none);
}
