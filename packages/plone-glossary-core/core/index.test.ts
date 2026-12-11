import * as core from './index';
import { createMatcher } from './matcher';
import { createMatcherCache } from './matcherCache';
import { mayShow } from './session';
import { DEFAULT_ACTIVATION_SETTINGS, withDefaults } from './settings';
import {
  definitionsByTerm,
  glossaryGroupsOf,
  itemsOf,
  joinDefinitions,
  sectionsOf,
  tooltipItemsOf,
} from './terms';

describe('core index', () => {
  it('exports createMatcher', () => {
    expect(core.createMatcher).toBe(createMatcher);
  });

  it('exports createMatcherCache', () => {
    expect(core.createMatcherCache).toBe(createMatcherCache);
  });

  it('exports the readers of the backend answers and the session decision', () => {
    expect(core.itemsOf).toBe(itemsOf);
    expect(core.definitionsByTerm).toBe(definitionsByTerm);
    expect(core.joinDefinitions).toBe(joinDefinitions);
    expect(core.tooltipItemsOf).toBe(tooltipItemsOf);
    expect(core.glossaryGroupsOf).toBe(glossaryGroupsOf);
    expect(core.sectionsOf).toBe(sectionsOf);
    expect(core.mayShow).toBe(mayShow);
  });

  it('exports the settings and their defaults', () => {
    expect(core.withDefaults).toBe(withDefaults);
    expect(core.DEFAULT_ACTIVATION_SETTINGS).toBe(DEFAULT_ACTIVATION_SETTINGS);
  });
});
