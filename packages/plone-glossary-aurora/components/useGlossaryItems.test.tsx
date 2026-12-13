import { act, cleanup, render, screen } from '@testing-library/react';
import config from '@plone/registry';
import { publishTerms, type LoadedTerms } from './termsStore';
import {
  contentIn,
  fixtureContent,
  ITEMS,
  ItemsProbe,
  stubApp,
  type Page,
  type ProbeRender,
} from './test-utils';
import { getMatcher } from './useGlossaryItems';

let page: Page;
let log: ProbeRender[];

beforeEach(() => {
  page = { session: null, content: fixtureContent };
  log = [];
});

afterEach(() => {
  cleanup();
  publishTerms(null);
  delete config.settings['glossary'];
});

/** Publishes `terms`, renders the probe at `path`, and gives its last render. */
async function itemsAt(path: string, terms: LoadedTerms | null) {
  publishTerms(terms);
  const app = stubApp(page, <ItemsProbe log={log} />);
  render(<app.Stub initialEntries={[path]} />);
  await screen.findByText('Page content');
  return { ...app, last: () => log.at(-1)!.items };
}

const loaded = (overrides: Partial<LoadedTerms> = {}): LoadedTerms => ({
  path: '/en',
  session: undefined,
  items: ITEMS,
  ...overrides,
});

describe('useGlossaryItems', () => {
  it('gives the stored items when all five conditions hold', async () => {
    const terms = loaded();
    const { last } = await itemsAt('/en/page', terms);
    expect(last()).toBe(terms.items);
  });

  it('gives null while the store holds no terms', async () => {
    const { last } = await itemsAt('/en/page', null);
    expect(last()).toBeNull();
  });

  it('gives null without content in the root loader data', async () => {
    page.content = () => undefined;
    const { last } = await itemsAt('/en/page', loaded());
    expect(last()).toBeNull();
  });

  it('gives null on a path that is no tooltip route', async () => {
    config.settings['glossary'] = { tooltipRoutes: ['/de/*'] };
    const { last } = await itemsAt('/en/page', loaded());
    expect(last()).toBeNull();
  });

  it('gives null when the stored terms belong to another navigation root', async () => {
    const { last } = await itemsAt('/de/seite', loaded());
    expect(last()).toBeNull();
  });

  it('gives null when the session may not see the stored terms', async () => {
    page.session = 'member';
    const { last } = await itemsAt('/en/page', loaded({ session: 'admin' }));
    expect(last()).toBeNull();
  });

  it('gives null to a reader without a login for terms of a login', async () => {
    const { last } = await itemsAt('/en/page', loaded({ session: 'admin' }));
    expect(last()).toBeNull();
  });

  it('gives terms requested without a login to a logged-in reader', async () => {
    page.session = 'admin';
    const { last } = await itemsAt('/en/page', loaded());
    expect(last()).toEqual(ITEMS);
  });

  it('gives terms of a login to the same login', async () => {
    page.session = 'admin';
    const { last } = await itemsAt('/en/page', loaded({ session: 'admin' }));
    expect(last()).toEqual(ITEMS);
  });

  it("takes the site root's empty @id as `/`", async () => {
    const { last } = await itemsAt('/about', loaded({ path: '/' }));
    expect(last()).toEqual(ITEMS);
  });

  it.each([
    ['an @id that is no string', contentIn(1)],
    ['an @id that is no path of the app', contentIn('http://backend/plone/en')],
    ['no navigation root', { '@id': '/en/page', '@components': {} }],
    ['no components', { '@id': '/en/page' }],
    ['content that is no object', 'page'],
  ])('gives null for content with %s', async (_, content) => {
    page.content = () => content;
    const { last } = await itemsAt('/en/page', loaded());
    expect(last()).toBeNull();
  });

  it('gives the same array across renders while the conditions hold', async () => {
    const terms = loaded();
    const { controls } = await itemsAt('/en/page', terms);
    await act(() => controls.navigate('/en/other'));
    await screen.findByText('Page content');
    const onOther = log.filter(({ pathname }) => pathname === '/en/other');
    expect(onOther.length).toBeGreaterThan(0);
    expect(log.every(({ items }) => items === terms.items)).toBe(true);
  });

  it('follows the store when it changes', async () => {
    const { last } = await itemsAt('/en/page', null);
    expect(last()).toBeNull();
    const terms = loaded();
    act(() => publishTerms(terms));
    expect(last()).toBe(terms.items);
    act(() => publishTerms(null));
    expect(last()).toBeNull();
  });
});

describe('getMatcher', () => {
  it('builds one matcher per term list and case rule, and keeps definitions as they are', () => {
    const items = [{ term: 'Climate', definition: ['<a href="/en/x">x</a>'] }];
    const matcher = getMatcher(items, false);
    expect(getMatcher(items, false)).toBe(matcher);
    expect(getMatcher(items, true)).not.toBe(matcher);
    expect(matcher.match('climate')).toEqual([
      {
        type: 'term',
        text: 'climate',
        key: 'Climate',
        definitions: ['<a href="/en/x">x</a>'],
      },
    ]);
  });
});
