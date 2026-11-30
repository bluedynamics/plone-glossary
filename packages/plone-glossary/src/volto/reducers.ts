import type { GlossaryTerm } from '../core';
import {
  CONTENT_WRITES,
  GET_GLOSSARY_TERMS,
  GET_GLOSSARY_TOOLTIP_TERMS,
} from './constants';

export interface TooltipTermsState {
  navroot: string | null;
  items: GlossaryTerm[];
  loading: boolean;
  loaded: boolean;
  error: unknown;
  /** Set when content was written since the request for these terms. */
  stale?: true;
}

export interface GlossaryEntry {
  '@id': string;
  id: string;
  title: string;
  terms: string[];
  definition: string;
  description: string;
}

export interface GlossaryTermsState {
  path: string | null;
  items: Record<string, GlossaryEntry[]>;
  loading: boolean;
  loaded: boolean;
  error: unknown;
  /** Set when content was written since the request for these terms. */
  stale?: true;
}

interface Action {
  type: string;
  navroot?: string;
  path?: string;
  result?: unknown;
  error?: unknown;
}

const initialTooltipTerms: TooltipTermsState = {
  navroot: null,
  items: [],
  loading: false,
  loaded: false,
  error: null,
};

const initialGlossaryTerms: GlossaryTermsState = {
  path: null,
  items: {},
  loading: false,
  loaded: false,
  error: null,
};

/**
 * Whether an answer belongs to the request in the state. A missing key in
 * the answer counts as `null`, as it does in the pending state.
 */
function isFor(key: string | undefined, expected: string | null): boolean {
  return (key ?? null) === expected;
}

const WRITE_SUCCESSES = new Set(
  CONTENT_WRITES.map((type) => `${type}_SUCCESS`),
);

/**
 * After a successful write in this browser the stored terms may be out of
 * date. The flag stays until the next request for them starts, also through
 * the answer of a request that was open during the write.
 */
function markStale<S extends { stale?: true }>(state: S, type: string): S {
  return WRITE_SUCCESSES.has(type) ? { ...state, stale: true } : state;
}

function itemsOf(result: unknown): unknown {
  return result && typeof result === 'object'
    ? (result as { items?: unknown }).items
    : undefined;
}

export function glossaryTooltipTerms(
  state: TooltipTermsState = initialTooltipTerms,
  action: Action,
): TooltipTermsState {
  switch (action.type) {
    case `${GET_GLOSSARY_TOOLTIP_TERMS}_PENDING`: {
      // Loading the same navroot again keeps its tooltips until newer terms
      // arrive.
      if (isFor(action.navroot, state.navroot)) {
        const { stale, ...rest } = state;
        return { ...rest, loading: true };
      }
      return {
        navroot: action.navroot ?? null,
        items: [],
        loading: true,
        loaded: false,
        error: null,
      };
    }
    case `${GET_GLOSSARY_TOOLTIP_TERMS}_SUCCESS`: {
      if (!isFor(action.navroot, state.navroot)) return state;
      const items = itemsOf(action.result);
      return {
        ...state,
        items: Array.isArray(items) ? (items as GlossaryTerm[]) : [],
        loading: false,
        loaded: true,
        error: null,
      };
    }
    case `${GET_GLOSSARY_TOOLTIP_TERMS}_FAIL`:
      if (!isFor(action.navroot, state.navroot)) return state;
      // A failed reload keeps the tooltips that were there; after a request
      // for another navroot the items are empty already.
      return {
        ...state,
        loading: false,
        loaded: true,
        error: action.error ?? true,
      };
    default:
      return markStale(state, action.type);
  }
}

export function glossaryTerms(
  state: GlossaryTermsState = initialGlossaryTerms,
  action: Action,
): GlossaryTermsState {
  switch (action.type) {
    case `${GET_GLOSSARY_TERMS}_PENDING`:
      return {
        path: action.path ?? null,
        items: {},
        loading: true,
        loaded: false,
        error: null,
      };
    case `${GET_GLOSSARY_TERMS}_SUCCESS`: {
      if (!isFor(action.path, state.path)) return state;
      const items = itemsOf(action.result);
      const usable =
        items && typeof items === 'object' && !Array.isArray(items);
      return {
        ...state,
        items: usable ? (items as Record<string, GlossaryEntry[]>) : {},
        loading: false,
        loaded: true,
        error: null,
      };
    }
    case `${GET_GLOSSARY_TERMS}_FAIL`:
      if (!isFor(action.path, state.path)) return state;
      return {
        ...state,
        items: {},
        loading: false,
        loaded: true,
        error: action.error ?? true,
      };
    default:
      return markStale(state, action.type);
  }
}
