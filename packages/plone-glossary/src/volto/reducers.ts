import {
  glossaryGroupsOf,
  tooltipItemsOf,
  type GlossaryEntry,
  type GlossaryTerm,
} from '@bluedynamics/plone-glossary-core/core';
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
      return {
        ...state,
        items: tooltipItemsOf(action.result),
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
      return {
        ...state,
        items: glossaryGroupsOf(terms, definitions),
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
