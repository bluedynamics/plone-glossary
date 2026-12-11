import type { ConfigType } from '@plone/registry';
import applyConfig from './index';

describe('applyConfig', () => {
  it('returns the configuration it was given', () => {
    const config = { settings: {} } as unknown as ConfigType;
    expect(applyConfig(config)).toBe(config);
  });
});
