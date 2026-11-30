import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';

/*
 * Every request carries a mark of its own, a fresh object. Volto's API
 * middleware passes it on to the pending action and to the answer, and a
 * reducer accepts only the answer that carries the mark of its latest
 * request. The marks are compared by identity; two marks are equal by
 * value, so two actions for the same key still compare equal.
 */

export function getTooltipTerms(navroot: string) {
  return {
    type: GET_GLOSSARY_TOOLTIP_TERMS,
    navroot,
    mark: {},
    request: { op: 'get', path: `${navroot}/@tooltip_terms` },
  };
}

export function getGlossaryTerms(path: string) {
  return {
    type: GET_GLOSSARY_TERMS,
    path,
    mark: {},
    request: { op: 'get', path: `${path}/@glossary_terms` },
  };
}
