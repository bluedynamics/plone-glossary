import applyConfig from './index';

describe('applyConfig of the core package', () => {
  it('returns the given configuration unchanged', () => {
    const config = { settings: { glossary: { caseSensitive: false } } };
    expect(applyConfig(config)).toBe(config);
    expect(config).toEqual({
      settings: { glossary: { caseSensitive: false } },
    });
  });
});
