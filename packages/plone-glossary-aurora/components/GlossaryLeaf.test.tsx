import { act, cleanup, render, screen } from '@testing-library/react';
import { BaseBoldPlugin } from '@platejs/basic-nodes';
import { BaseLinkPlugin } from '@platejs/link';
import config from '@plone/registry';
import {
  BaseParagraphPlugin,
  createSlatePlugin,
  getEditorPlugin,
  type AnyPluginConfig,
  type TLinkElement,
  type Value,
} from 'platejs';
import {
  Plate,
  PlateController,
  PlateView,
  usePlateEditor,
} from 'platejs/react';
import {
  createStaticEditor,
  PlateStatic,
  SlateElement,
  type SlateElementProps,
} from 'platejs/static';
import { lazy, Suspense, useMemo, type ComponentType } from 'react';
import { useLocale } from 'react-aria-components';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import {
  createMemoryRouter,
  createStaticHandler,
  createStaticRouter,
  Outlet,
  RouterProvider,
  StaticRouterProvider,
  type RouteObject,
} from 'react-router';
import type { GlossaryTerm } from '@bluedynamics/plone-glossary-core/core';
import type { GlossaryTriggerProps } from '@bluedynamics/plone-glossary-core/react';
import renderer, { GlossaryPlugin } from '../config/plate-renderer';
import { publishTerms, type LoadedTerms } from './termsStore';
import { fixtureContent } from './test-utils';

const TERMS: GlossaryTerm[] = [
  { term: 'Climate', definition: ['<p>The weather over a long time.</p>'] },
  { term: 'REST', definition: ['<p>An interface of the backend.</p>'] },
];

/** The terms of the navigation root `/en`, loaded without a login. */
const IN_EN: LoadedTerms = { path: '/en', session: undefined, items: TERMS };

/**
 * The page of the tests: the title `Climate Change`, then a paragraph with a
 * plain, a bold, and a plain run, and a link, as Aurora converts a page.
 * Slate keeps a text on each side of an inline element.
 */
const PAGE: Value = [
  { type: 'title', children: [{ text: 'Climate Change' }] },
  {
    type: 'p',
    children: [
      { text: 'Climate is ' },
      { text: 'REST', bold: true },
      { text: ' and ' },
      { type: 'a', url: '/en/climate', children: [{ text: 'climate' }] },
      { text: '' },
    ],
  },
];

/** Aurora's renderer renders the title with an element of its own. */
function TitleElement(props: SlateElementProps) {
  return (
    <h1 {...props.attributes} className="slate-title">
      {props.children}
    </h1>
  );
}

const TitlePlugin = createSlatePlugin({
  key: 'title',
  node: { isElement: true, type: 'title', component: TitleElement },
});

/** Aurora's link renders the registry's `Link`, an `a`, inside a `span`. */
function LinkElement(props: SlateElementProps<TLinkElement>) {
  return (
    <SlateElement {...props} as="span">
      <a href={props.element.url}>{props.children}</a>
    </SlateElement>
  );
}

/**
 * The plugins of Aurora's renderer that the page needs, in the renderer's
 * order: the paragraph, the link, the marks, then the title.
 */
const AURORA_PLUGINS: AnyPluginConfig[] = [
  BaseParagraphPlugin,
  BaseLinkPlugin.withComponent(LinkElement),
  BaseBoldPlugin,
  TitlePlugin,
];

/**
 * The renderer's plugins with the adapter's, as Aurora's
 * `composeRendererExtensions` applies an extension: a function gets the
 * plugins and returns the new list, a list is appended.
 */
function rendererPlugins(glossary = true): AnyPluginConfig[] {
  if (!glossary) return AURORA_PLUGINS;
  const { plugins } = renderer;
  return typeof plugins === 'function'
    ? plugins(AURORA_PLUGINS)
    : [...AURORA_PLUGINS, ...plugins];
}

// The document of the page, a test may change it before it renders.
let value: Value;
let glossaryPlugin: boolean;
let locale: string;

/** The plain editor of Plate, with the static renderer. */
function StaticDocument() {
  const editor = useMemo(
    () =>
      createStaticEditor({
        plugins: rendererPlugins(glossaryPlugin),
        value: structuredClone(value),
      }),
    [],
  );
  return <PlateStatic editor={editor} />;
}

/**
 * Plate's React editor, read-only, and its static view, as Aurora's
 * `SomersaultRenderer` renders them with its `PlateRenderer`.
 */
function ReactDocument() {
  const editor = usePlateEditor({
    plugins: rendererPlugins(glossaryPlugin),
    value: structuredClone(value),
  });
  return (
    <PlateController>
      <Plate editor={editor} readOnly>
        <PlateView editor={editor} />
      </Plate>
    </PlateController>
  );
}

/** The data of Aurora's root loader at `pathname`. */
function rootData(pathname: string) {
  // The CMS UI loads the content of the path after its own prefix.
  const path = pathname.replace(/^\/@@translate(?=\/|$)/, '') || '/';
  return { content: fixtureContent(path), glossarySession: null, locale };
}

/**
 * The routes of an Aurora app that render the document: the two content
 * routes of the public layout, with Aurora's ids, and a page of the CMS UI,
 * which renders a document too, as the translation form shows its source.
 */
function routes(Document: ComponentType): RouteObject[] {
  return [
    {
      id: 'root',
      path: '/',
      loader: ({ request }) => rootData(new URL(request.url).pathname),
      Component: Outlet,
      children: [
        { id: 'content-index', index: true, Component: Document },
        { path: '@@translate/*', Component: Document },
        { id: 'content', path: '*', Component: Document },
      ],
    },
  ];
}

/** The page at `path` as the server renders it. */
async function serverRender(Document: ComponentType, path: string) {
  const handler = createStaticHandler(routes(Document));
  const context = await handler.query(new Request(`http://localhost${path}`));
  if (context instanceof Response) throw new Error('no context');
  return renderToString(
    <StaticRouterProvider
      router={createStaticRouter(handler.dataRoutes, context)}
      context={context}
      hydrate={false}
    />,
  );
}

/** A browser's router at `path`, with the root loader's data at hand. */
function browserRouter(Document: ComponentType, path: string) {
  return createMemoryRouter(routes(Document), {
    initialEntries: [path],
    hydrationData: { loaderData: { root: rootData(path) } },
  });
}

/** Lets React's updates and the activation of the occurrences settle. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

/** Renders the page at `path` in the browser, without hydration. */
async function renderAt(Document: ComponentType, path: string) {
  const router = browserRouter(Document, path);
  const result = render(
    <main>
      <RouterProvider router={router} />
    </main>,
  );
  await settle();
  return { ...result, router };
}

const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((element) => element.textContent);

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  value = PAGE;
  glossaryPlugin = true;
  locale = 'en';
  consoleError = vi.spyOn(console, 'error');
});

afterEach(() => {
  cleanup();
  // A hydrated root stays mounted until the test has finished.
  act(() => publishTerms(null));
  delete config.settings['glossary'];
  delete config.components['GlossaryTrigger'];
  expect(consoleError).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe.each([
  ['the static editor', StaticDocument],
  ["Plate's React editor, as Aurora's renderer", ReactDocument],
])('a document of %s', (_, Document) => {
  it('renders each run on the server as one wrapper with its text, inside its own elements, without terms', async () => {
    // Terms that an earlier page loaded never reach the server's markup.
    publishTerms(IN_EN);
    const page = document.createElement('div');
    page.innerHTML = await serverRender(Document, '/en/page');
    expect(texts(page, 'span.glossary-text')).toEqual([
      'Climate Change',
      'Climate is ',
      'REST',
      ' and ',
      'climate',
    ]);
    expect(
      page.querySelector('h1.slate-title span.glossary-text'),
    ).toHaveTextContent('Climate Change');
    // The mark and the link keep their elements, the wrapper sits inside.
    expect(page.querySelector('strong span.glossary-text')).toHaveTextContent(
      'REST',
    );
    expect(
      page.querySelector('a[href="/en/climate"] span.glossary-text'),
    ).toHaveTextContent('climate');
    expect(
      page.querySelector('span.glossary-text strong, span.glossary-text a'),
    ).toBeNull();
    expect(page.querySelector('.glossary-term')).toBeNull();
  });

  it("hydrates the server's markup without an error and then shows the terms an earlier page loaded", async () => {
    const main = document.createElement('main');
    main.innerHTML = await serverRender(Document, '/en/page');
    document.body.append(main);
    onTestFinished(() => main.remove());
    const wrappers = [...main.querySelectorAll('span.glossary-text')];
    publishTerms(IN_EN);
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(
        main,
        <RouterProvider router={browserRouter(Document, '/en/page')} />,
        { onRecoverableError },
      ),
    );
    onTestFinished(() => act(() => root.unmount()));
    await settle();
    expect(onRecoverableError).not.toHaveBeenCalled();
    // The same wrappers, now with the terms in them.
    expect([...main.querySelectorAll('span.glossary-text')]).toEqual(wrappers);
    expect(texts(main, 'span.glossary-term')).toEqual([
      'Climate',
      'Climate',
      'REST',
      'climate',
    ]);
    // No trigger inside the link.
    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Climate', 'Climate', 'REST']);
    expect(main.querySelector('a .glossary-term--active')).toBeNull();
  });

  // Aurora loads its renderer lazily: the page hydrates, the loader stores
  // the terms, and the document hydrates once the renderer has loaded.
  it('hydrates a lazily loaded document without an error when the terms arrive before it', async () => {
    const Loaded = () => (
      <Suspense fallback={null}>
        <Document />
      </Suspense>
    );
    const main = document.createElement('main');
    main.innerHTML = await serverRender(Loaded, '/en/page');
    document.body.append(main);
    onTestFinished(() => main.remove());
    let load = () => {};
    const LazyDocument = lazy(
      () =>
        new Promise<{ default: ComponentType }>((resolve) => {
          load = () => resolve({ default: Document });
        }),
    );
    const Loading = () => (
      <Suspense fallback={null}>
        <LazyDocument />
      </Suspense>
    );
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(
        main,
        <RouterProvider router={browserRouter(Loading, '/en/page')} />,
        { onRecoverableError },
      ),
    );
    onTestFinished(() => act(() => root.unmount()));
    act(() => publishTerms(IN_EN));
    expect(main.querySelector('.glossary-term')).toBeNull();
    await act(async () => load());
    await settle();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(texts(main, 'span.glossary-term')).toEqual([
      'Climate',
      'Climate',
      'REST',
      'climate',
    ]);
  });

  it('shows terms that arrive after the first render in the same wrappers', async () => {
    const { container } = await renderAt(Document, '/en/page');
    const wrappers = [...container.querySelectorAll('span.glossary-text')];
    expect(wrappers).toHaveLength(5);
    expect(container.querySelector('.glossary-term')).toBeNull();
    act(() => publishTerms(IN_EN));
    await settle();
    expect([...container.querySelectorAll('span.glossary-text')]).toEqual(
      wrappers,
    );
    expect(texts(container, 'span.glossary-term')).toEqual([
      'Climate',
      'Climate',
      'REST',
      'climate',
    ]);
  });

  it('shows terms on the index route of the public layout too', async () => {
    publishTerms({ path: '/', session: undefined, items: TERMS });
    const { container } = await renderAt(Document, '/');
    expect(texts(container, 'span.glossary-term')).toEqual([
      'Climate',
      'Climate',
      'REST',
      'climate',
    ]);
  });

  // A limit, which version 1 shares: a term is matched inside one run, so a
  // word that formatting splits into runs gets no tooltip.
  it('gives no term to a word that formatting splits into two runs', async () => {
    value = [
      { type: 'p', children: [{ text: 'Cli' }, { text: 'mate', bold: true }] },
    ];
    publishTerms(IN_EN);
    const { container } = await renderAt(Document, '/en/page');
    expect(texts(container, 'span.glossary-text')).toEqual(['Cli', 'mate']);
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('renders no wrapper for an empty run and for a run of whitespace', async () => {
    value = [
      { type: 'p', children: [{ text: '' }] },
      { type: 'p', children: [{ text: ' \n ' }] },
    ];
    publishTerms(IN_EN);
    const { container } = await renderAt(Document, '/en/page');
    expect(container.querySelector('.glossary-text')).toBeNull();
    expect(texts(container, '[data-slate-string]')).toEqual(['﻿', ' \n ']);
  });

  // The CMS UI renders documents too, as the translation form renders its
  // source, and the loader of the terms clears them only after the first
  // commit of such a page. The text runs there are Plate's own, in every
  // commit, also while terms of the same navigation root are stored.
  it('leaves the runs as Plate renders them on a page outside the public layout', async () => {
    publishTerms(IN_EN);
    const { container, router } = await renderAt(Document, '/en/page');
    expect(container.querySelectorAll('.glossary-term')).toHaveLength(4);
    await act(() => router.navigate('/@@translate/en/page'));
    expect(
      container.querySelector('.glossary-text, .glossary-term'),
    ).toBeNull();
    // Only Plate's data attribute of the decoration differs from the
    // document without the plugin.
    const translate = container.innerHTML.replaceAll(
      ' data-slate-glossary="true"',
      '',
    );
    cleanup();
    glossaryPlugin = false;
    expect(
      (await renderAt(Document, '/@@translate/en/page')).container.innerHTML,
    ).toBe(translate);
  });

  it('passes the settings, the locale of the root loader, and the registered trigger to the text', async () => {
    function Trigger({ text, term, showTermHeading }: GlossaryTriggerProps) {
      return (
        <span
          data-testid="trigger"
          data-term={term}
          data-heading={String(showTermHeading)}
          data-locale={useLocale().locale}
        >
          {text}
        </span>
      );
    }
    config.registerComponent({ name: 'GlossaryTrigger', component: Trigger });
    config.settings['glossary'] = {
      caseSensitive: true,
      mentionTermInTooltip: true,
    };
    locale = 'de';
    publishTerms(IN_EN);
    await renderAt(Document, '/en/page');
    await settle();
    const triggers = screen.getAllByTestId('trigger');
    // Case-sensitive: the link's `climate` is no occurrence of `Climate`.
    expect(triggers.map((trigger) => trigger.textContent)).toEqual([
      'Climate',
      'Climate',
      'REST',
    ]);
    expect(triggers[0]).toHaveAttribute('data-term', 'Climate');
    expect(triggers[0]).toHaveAttribute('data-heading', 'true');
    expect(triggers[0]).toHaveAttribute('data-locale', 'de');
  });

  // React Router compiles a route's pattern each time it matches it, and
  // warns each time about a pattern such as `/en*`. The page's state is read
  // once for the document, so the number of warnings does not grow with the
  // number of runs.
  it('reads the state of the page once per render of the document, not once per run', async () => {
    config.settings['glossary'] = { tooltipRoutes: ['/en*'] };
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const warnings = () =>
      consoleWarn.mock.calls.filter(([message]) =>
        String(message).includes('Route path "/en*"'),
      ).length;
    value = [{ type: 'p', children: [{ text: 'Climate' }] }];
    await renderAt(Document, '/en/page');
    const forOneRun = warnings();
    cleanup();
    consoleWarn.mockClear();
    value = Array.from({ length: 8 }, () => ({
      type: 'p',
      children: [{ text: 'Climate' }],
    }));
    await renderAt(Document, '/en/page');
    expect(forOneRun).toBeGreaterThan(0);
    expect(warnings()).toBe(forOneRun);
  });
});

describe('the plugin', () => {
  const editor = createStaticEditor({ plugins: [GlossaryPlugin] });
  const plugin = editor.getPlugin(GlossaryPlugin);
  const decorate = (
    entry: Parameters<NonNullable<typeof plugin.decorate>>[0]['entry'],
  ) => plugin.decorate!({ ...getEditorPlugin(editor, plugin), entry });

  it('marks a text as one range', () => {
    expect(decorate([{ text: 'Climate' }, [0, 1]])).toEqual([
      {
        anchor: { path: [0, 1], offset: 0 },
        focus: { path: [0, 1], offset: 7 },
        glossary: true,
      },
    ]);
  });

  it('marks no element and no empty text', () => {
    expect(
      decorate([{ type: 'p', children: [{ text: 'Climate' }] }, [0]]),
    ).toBeUndefined();
    expect(decorate([{ text: '' }, [0, 0]])).toBeUndefined();
  });

  it("goes first in the renderer's plugins and keeps the others in their order", () => {
    expect(rendererPlugins()).toEqual([GlossaryPlugin, ...AURORA_PLUGINS]);
  });
});
