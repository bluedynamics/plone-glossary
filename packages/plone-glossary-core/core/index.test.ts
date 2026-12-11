import * as core from './index';
import { createMatcher } from './matcher';
import { createMatcherCache } from './matcherCache';
import { BYPASS_PARAMETER, uncachedPath } from './requests';
import { mayShow, tokenSubject } from './session';
import { DEFAULT_ACTIVATION_SETTINGS, withDefaults } from './settings';
import { glossaryGroupsOf, sectionsOf, tooltipItemsOf } from './terms';

describe('core index', () => {
  it('exports createMatcher', () => {
    expect(core.createMatcher).toBe(createMatcher);
  });

  it('exports createMatcherCache', () => {
    expect(core.createMatcherCache).toBe(createMatcherCache);
  });

  it('exports the readers of the backend answers and the session decision', () => {
    expect(core.tooltipItemsOf).toBe(tooltipItemsOf);
    expect(core.glossaryGroupsOf).toBe(glossaryGroupsOf);
    expect(core.sectionsOf).toBe(sectionsOf);
    expect(core.mayShow).toBe(mayShow);
  });

  it('exports the helpers of the requests and the session that both adapters use', () => {
    expect(core.uncachedPath).toBe(uncachedPath);
    expect(core.BYPASS_PARAMETER).toBe(BYPASS_PARAMETER);
    expect(core.tokenSubject).toBe(tokenSubject);
  });

  it('exports the settings and their defaults', () => {
    expect(core.withDefaults).toBe(withDefaults);
    expect(core.DEFAULT_ACTIVATION_SETTINGS).toBe(DEFAULT_ACTIVATION_SETTINGS);
  });
});
