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
  /** The mark of the latest request, see `actions.ts`. */
  mark?: object;
  /** The session the items were requested for (R103). */
  session?: string;
  /** The session of the latest request. */
  requested?: string;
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
  /** The mark of the latest request, see `actions.ts`. */
  mark?: object;
  /** The session the items were requested for (R103). */
  session?: string;
}

interface Action {
  type: string;
  navroot?: string;
  path?: string;
  mark?: object;
  session?: string;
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
 * Whether a key names the one in the state. A missing key counts as `null`,
 * as it does in the pending state.
 */
function isFor(key: string | undefined, expected: string | null): boolean {
  return (key ?? null) === expected;
}

/** Whether an answer belongs to the latest request in the state. */
function answers(action: Action, state: { mark?: object }): boolean {
  return action.mark === state.mark;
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
        // The items keep the session they were requested for.
        const { stale, ...rest } = state;
        return {
          ...rest,
          loading: true,
          mark: action.mark,
          requested: action.session,
        };
      }
      return {
        navroot: action.navroot ?? null,
        items: [],
        loading: true,
        loaded: false,
        error: null,
        mark: action.mark,
        session: action.session,
        requested: action.session,
      };
    }
    case `${GET_GLOSSARY_TOOLTIP_TERMS}_SUCCESS`: {
      if (!answers(action, state)) return state;
      const items = itemsOf(action.result);
      return {
        ...state,
        items: Array.isArray(items) ? (items as GlossaryTerm[]) : [],
        session: action.session,
        loading: false,
        loaded: true,
        error: null,
      };
    }
    case `${GET_GLOSSARY_TOOLTIP_TERMS}_FAIL`:
      if (!answers(action, state)) return state;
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
        mark: action.mark,
        session: action.session,
      };
    case `${GET_GLOSSARY_TERMS}_SUCCESS`: {
      if (!answers(action, state)) return state;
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
      if (!answers(action, state)) return state;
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
