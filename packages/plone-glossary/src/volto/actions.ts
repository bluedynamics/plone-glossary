import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';

/*
 * Every request carries a mark of its own, a fresh object. Volto's API
 * middleware passes it on to the pending action and to the answer, and a
 * reducer accepts only the answer that carries the mark of its latest
 * request. The marks are compared by identity; two marks are equal by
 * value, so two actions for the same key still compare equal.
 */

/**
 * `session`: the session the terms are requested for, see `sessionOf`;
 * `undefined` for a reader who is not logged in.
 */
export function getTooltipTerms(navroot: string, session?: string) {
  return {
    type: GET_GLOSSARY_TOOLTIP_TERMS,
    navroot,
    session,
    mark: {},
    request: { op: 'get', path: `${navroot}/@tooltip_terms` },
  };
}

/**
 * One load of the glossary view, two requests: `@glossary_terms` for the
 * letters, titles, variants and addresses of the terms, and `@tooltip_terms`
 * of the same glossary for the definitions, which the backend's output
 * filter has passed. `definition` of `@glossary_terms` is the stored input,
 * unfiltered, and is never used. Volto's API middleware runs both together
 * and answers with both results, in this order, or fails when either fails.
 */
export function getGlossaryTerms(path: string, session?: string) {
  return {
    type: GET_GLOSSARY_TERMS,
    path,
    session,
    mark: {},
    request: [
      { op: 'get', path: `${path}/@glossary_terms` },
      { op: 'get', path: `${path}/@tooltip_terms` },
    ],
  };
}
