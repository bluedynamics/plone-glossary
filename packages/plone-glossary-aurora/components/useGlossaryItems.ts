// The terms that a text of the page may show, for the leaves of Aurora's
// Plate renderer.
import {
  createMatcherCache,
  mayShow,
  type GlossaryTerm,
} from '@bluedynamics/plone-glossary-core/core';
import { useGlossaryPage } from './page';
import { useLoadedTerms } from './termsStore';

/**
 * The matchers of the term lists. The terms route has turned the backend's
 * addresses of each definition into the app's on the server already, where
 * Aurora knows the backend's address, so the browser keeps them as they are.
 */
export const getMatcher = createMatcherCache((html) => html);

/**
 * The loaded terms, when the page may show them: the page has content and a
 * tooltip route, the terms belong to its navigation root, and its session may
 * see them. `null` otherwise, also on the server and in the hydrating render.
 * The same array while that holds, so that the matcher is built once.
 */
export function useGlossaryItems(): readonly GlossaryTerm[] | null {
  const stored = useLoadedTerms();
  const { navroot, session, tooltips } = useGlossaryPage();
  // A page without a navigation root has `null`, which no stored path is.
  return stored &&
    tooltips &&
    stored.path === navroot &&
    mayShow(stored.session, session)
    ? stored.items
    : null;
}
