import * as core from './index';
import { createMatcher } from './matcher';
import { mayShow } from './session';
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

  it('exports the readers of the backend answers and the session decision', () => {
    expect(core.itemsOf).toBe(itemsOf);
    expect(core.definitionsByTerm).toBe(definitionsByTerm);
    expect(core.joinDefinitions).toBe(joinDefinitions);
    expect(core.tooltipItemsOf).toBe(tooltipItemsOf);
    expect(core.glossaryGroupsOf).toBe(glossaryGroupsOf);
    expect(core.sectionsOf).toBe(sectionsOf);
    expect(core.mayShow).toBe(mayShow);
  });
});
