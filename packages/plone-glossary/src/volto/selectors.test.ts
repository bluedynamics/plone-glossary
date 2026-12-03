import config from '@plone/volto/registry';
import { getNavroot, glossaryPath } from './selectors';

describe('getNavroot', () => {
  it('reads the navroot from the content', () => {
    const content = {
      '@components': {
        navroot: { navroot: { '@id': 'http://localhost:8080/Plone/de' } },
      },
    };
    expect(getNavroot(content)).toBe('/de');
  });

  it.each([[undefined], [{}], [{ '@components': {} }]])(
    'falls back to the site root for %j',
    (c) => {
      expect(getNavroot(c)).toBe('');
    },
  );
});

// R105: content whose navigation root is not expanded yet, such as the
// answer of a create request that Volto keeps as the content until the
// new page has loaded.
describe('getNavroot for content whose navigation root is not expanded', () => {
  const unexpandedAt = (path: string) => ({
    '@id': `http://localhost:8080/Plone${path}`,
    '@components': {
      navroot: { '@id': `http://localhost:8080/Plone${path}/@navroot` },
    },
  });
  const original = config.settings.apiExpanders;
  afterEach(() => {
    config.settings.apiExpanders = original;
  });

  it('waits when the project asks Volto to expand the navigation root', () => {
    config.settings.apiExpanders = [
      { match: '', GET_CONTENT: ['breadcrumbs', 'navroot'] },
    ];
    expect(getNavroot(unexpandedAt('/en/new'))).toBeNull();
  });

  it('uses the site root when the project does not ask for it', () => {
    // An entry for an action that is not GET_CONTENT, which the types of
    // Volto do not name.
    config.settings.apiExpanders = [
      { match: '', GET_CONTENT: ['breadcrumbs'] },
      { match: '/en', GET_SOMETHING_ELSE: ['navroot'] },
    ] as typeof config.settings.apiExpanders;
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    config.settings.apiExpanders = [];
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    // Volto's API middleware reads a missing setting as no expanders.
    config.settings.apiExpanders = undefined as never;
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
  });

  it('matches the expanders by path, as Volto does', () => {
    config.settings.apiExpanders = [{ match: '/de', GET_CONTENT: ['navroot'] }];
    expect(getNavroot(unexpandedAt('/en/new'))).toBe('');
    expect(getNavroot(unexpandedAt('/de/neu'))).toBeNull();
  });

  it('uses the site root when the content has no navigation root component', () => {
    config.settings.apiExpanders = [{ match: '', GET_CONTENT: ['navroot'] }];
    expect(getNavroot({ '@components': {} })).toBe('');
    expect(getNavroot({})).toBe('');
    const { '@id': id, ...withoutId } = unexpandedAt('/en/new');
    expect(id).toBeTruthy();
    expect(getNavroot(withoutId)).toBe('');
    // Expanded, but without an address: nothing to wait for.
    expect(
      getNavroot({ '@id': id, '@components': { navroot: { navroot: {} } } }),
    ).toBe('');
  });
});

// The extender on the server and the view in the browser store and find the
// terms of a glossary under this path.
describe('glossaryPath', () => {
  it("is the content's @id relative to the app, whatever the location", () => {
    expect(
      glossaryPath({ '@id': 'http://localhost:3000/de/glossar' }, '/en/other'),
    ).toBe('/de/glossar');
  });

  it('is the base URL of the location for content without an @id', () => {
    expect(glossaryPath({}, '/en/glossary')).toBe('/en/glossary');
  });
});
