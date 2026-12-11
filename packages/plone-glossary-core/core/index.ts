export { createMatcher } from './matcher';
export { createMatcherCache } from './matcherCache';
export { mayShow } from './session';
export { DEFAULT_ACTIVATION_SETTINGS, withDefaults } from './settings';
export {
  definitionsByTerm,
  glossaryGroupsOf,
  itemsOf,
  joinDefinitions,
  sectionsOf,
  tooltipItemsOf,
} from './terms';
export type {
  GlossaryEntry,
  GlossaryListEntry,
  GlossarySection,
} from './terms';
export type { GlossarySettings, RouteSupport } from './settings';
export type { GlossaryTerm, Matcher, Segment } from './types';
