import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';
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
  /**
   * `true` after a failed request. Nothing of the request or the answer is
   * kept: the store is serialized into every server-rendered page.
   */
  error: true | null;
  /** Set when content was written since the request for these terms. */
  stale?: true;
  /** The mark of the latest request, see `actions.ts`. */
  mark?: object | undefined;
  /**
   * The session the items were requested for, `undefined` without a login.
   * Items of a logged-in session are shown to no other session, items
   * requested without a login to every session.
   */
  session?: string | undefined;
  /** The session of the latest request. */
  requested?: string | undefined;
}

/**
 * An entry of `@glossary_terms` as the store holds it: without its
 * `definition`, the stored input, and with the definitions that the backend
 * filtered. The package inserts only filtered HTML into the page.
 */
export interface GlossaryEntry {
  '@id': string;
  id: string;
  title: string;
  terms: string[];
  description: string;
  /**
   * The definitions of `@tooltip_terms` of the glossary under the entry's
   * exact title, without empty ones and without repeats.
   */
  definitions: string[];
}

export interface GlossaryTermsState {
  path: string | null;
  items: Record<string, GlossaryEntry[]>;
  loading: boolean;
  loaded: boolean;
  /**
   * `true` after a failed request. Nothing of the request or the answer is
   * kept: the store is serialized into every server-rendered page.
   */
  error: true | null;
  /** Set when content was written since the request for these terms. */
  stale?: true;
  /** The mark of the latest request, see `actions.ts`. */
  mark?: object | undefined;
  /**
   * The session the items were requested for, `undefined` without a login.
   * Items of a logged-in session are shown to no other session, items
   * requested without a login to every session.
   */
  session?: string | undefined;
}

interface Action {
  type: string;
  navroot?: string;
  path?: string;
  mark?: object;
  session?: string;
  result?: unknown;
  /** The request's error, which Volto's middleware passes on; never kept. */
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

/** The glossary terms after a failed request. */
const glossaryTermsFailed = {
  items: {},
  loading: false,
  loaded: true,
  error: true,
} as const;

/**
 * Whether a key names the one in the state. A missing key counts as `null`,
 * as it does in the pending state.
 */
function isFor(key: string | undefined, expected: string | null): boolean {
  return (key ?? null) === expected;
}

/** Whether an answer belongs to the latest request in the state. */
function answers(
  action: Action,
  state: { mark?: object | undefined },
): boolean {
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

/**
 * The definitions of an answer of `@tooltip_terms` by term, without empty
 * ones and without repeats. Items and values of another shape are left out.
 */
function definitionsByTerm(result: unknown): Map<string, string[]> {
  const byTerm = new Map<string, string[]>();
  const items = itemsOf(result);
  for (const item of Array.isArray(items) ? items : []) {
    const { term, definition } = (item ?? {}) as {
      term?: unknown;
      definition?: unknown;
    };
    if (typeof term !== 'string' || !Array.isArray(definition)) continue;
    const known = byTerm.get(term) ?? [];
    for (const value of definition) {
      if (typeof value === 'string' && value && !known.includes(value)) {
        known.push(value);
      }
    }
    byTerm.set(term, known);
  }
  return byTerm;
}

/**
 * The groups of `@glossary_terms`, each entry with the definitions of
 * `@tooltip_terms` of the same glossary under its exact title, and without
 * its own `definition`, which the backend did not filter and which the store
 * never keeps. Groups and entries of another shape stay as they are, the view
 * leaves them out.
 */
function joinDefinitions(
  groups: Record<string, unknown>,
  byTerm: Map<string, string[]>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(groups).map(([letter, entries]) => [
      letter,
      Array.isArray(entries)
        ? entries.map((entry: unknown) => {
            if (!entry || typeof entry !== 'object') return entry;
            const joined: Record<string, unknown> = { ...entry };
            delete joined['definition'];
            // Every key is a string: a title of another type finds nothing.
            joined['definitions'] = byTerm.get(joined['title'] as string) ?? [];
            return joined;
          })
        : entries,
    ]),
  );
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
        error: true,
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
      // The results of both requests, see `getGlossaryTerms`. Volto always
      // passes a list for a list of requests; anything else counts as a
      // failed request.
      if (!Array.isArray(action.result) || action.result.length !== 2) {
        return { ...state, ...glossaryTermsFailed };
      }
      const [terms, definitions] = action.result as [unknown, unknown];
      const items = itemsOf(terms);
      const usable =
        items && typeof items === 'object' && !Array.isArray(items);
      return {
        ...state,
        items: usable
          ? (joinDefinitions(
              items as Record<string, unknown>,
              definitionsByTerm(definitions),
            ) as Record<string, GlossaryEntry[]>)
          : {},
        loading: false,
        loaded: true,
        error: null,
      };
    }
    case `${GET_GLOSSARY_TERMS}_FAIL`:
      if (!answers(action, state)) return state;
      return { ...state, ...glossaryTermsFailed };
    default:
      return markStale(state, action.type);
  }
}
