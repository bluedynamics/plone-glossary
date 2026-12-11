import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import type { ComponentType, ReactNode } from 'react';
import config from '@plone/volto/registry';
import {
  GlossaryTrigger as EntryTrigger,
  type GlossaryTriggerProps,
} from '../index';
import { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
import {
  expectNoA11yViolations,
  FOREIGN_REWRITES,
} from '@bluedynamics/plone-glossary-core/react/test-utils';
import GlossaryText from './GlossaryText';
import { jwt, makeState, makeStore } from './test-utils';

const mockStore = configureStore();

function show(state = makeState(), text: string = 'Das Klima') {
  return render(
    <Provider store={mockStore(state)}>
      <main>
        <GlossaryText text={text} />
      </main>
    </Provider>,
  );
}

let consoleError: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  config.registerComponent({
    name: 'GlossaryTrigger',
    component: GlossaryTrigger as ComponentType,
  });
  consoleError = vi.spyOn(console, 'error');
  consoleWarn = vi.spyOn(console, 'warn');
});

afterEach(() => {
  cleanup();
  delete config.settings.glossary;
  expect(consoleError).not.toHaveBeenCalled();
  expect(consoleWarn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe('GlossaryText', () => {
  it('renders plain text while no terms are loaded', () => {
    const { container } = show(makeState({ loaded: false }));
    expect(container.textContent).toBe('Das Klima');
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('renders occurrences for a plain string', async () => {
    show();
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
  });

  it('renders plain text on a CMS UI route', () => {
    const { container } = show(makeState({ pathname: '/de/page/edit' }));
    expect(container.querySelector('.glossary-term')).toBeNull();
    expect(container.textContent).toBe('Das Klima');
  });

  it('renders plain text outside the tooltip routes', () => {
    config.settings.glossary = { tooltipRoutes: ['/documentation'] };
    const { container } = show(makeState({ pathname: '/news' }));
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('does not use terms of another navigation root', () => {
    const { container } = show(
      makeState({ navroot: '/de', contentNavroot: '/en' }),
    );
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('uses the trigger registered as GlossaryTrigger', async () => {
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: (({ text }: { text: string }) => (
        <i data-testid="stub">{text}</i>
      )) as ComponentType,
    });
    show();
    expect(await screen.findByTestId('stub')).toHaveTextContent('Klima');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders a registered wrapper of the exported trigger with its behavior', async () => {
    // The wrapper of the guide "Replace or wrap the trigger", with the import
    // renamed.
    function MarkedTrigger(props: GlossaryTriggerProps) {
      return (
        <>
          <EntryTrigger {...props} />
          <span className="my-glossary-marker" aria-hidden="true" />
        </>
      );
    }
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: MarkedTrigger as ComponentType,
    });
    const { container } = show();
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Klima' });
    const occurrence = container.querySelector('.glossary-term--active')!;
    expect(occurrence).toContainElement(button);
    expect(occurrence.querySelector('.my-glossary-marker')).not.toBeNull();
    expect(container.textContent).toBe('Das Klima');
    await expectNoA11yViolations(container);
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(
      screen.getByRole('dialog', { name: 'Klima' }),
    );
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await expectNoA11yViolations(document.body);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    // The focus returns in an animation frame.
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('passes mentionTermInTooltip to the trigger', async () => {
    config.settings.glossary = { mentionTermInTooltip: true };
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: (({ showTermHeading }: { showTermHeading?: boolean }) => (
        <i data-testid="stub">{String(showTermHeading)}</i>
      )) as ComponentType,
    });
    show();
    expect(await screen.findByTestId('stub')).toHaveTextContent('true');
  });

  it('does not re-render the text on a content change that leaves the terms', async () => {
    let renders = 0;
    config.registerComponent({
      name: 'GlossaryTrigger',
      component: (({ text }: { text: string }) => {
        renders += 1;
        return <i data-testid="stub">{text}</i>;
      }) as ComponentType,
    });
    type S = ReturnType<typeof makeState>;
    const store = makeStore((state: S = makeState(), action) =>
      action.type === 'CONTENT_REFRESHED'
        ? { ...state, content: { data: { ...state.content.data } } }
        : state,
    );
    render(
      <Provider store={store as never}>
        <main>
          <GlossaryText text="Das Klima" />
        </main>
      </Provider>,
    );
    await screen.findByTestId('stub');
    const before = renders;
    // Volto loads the content once more after hydration: a new object for
    // the same page and the same navigation root.
    act(() => {
      store.dispatch({ type: 'CONTENT_REFRESHED' });
    });
    expect(renders).toBe(before);
  });

  it('turns backend URLs in definitions into app URLs', async () => {
    const api = config.settings.apiPath;
    show(
      makeState({
        items: [
          {
            term: 'Klima',
            definition: [
              `<p><a href="${api}/de/wetter">Wetter</a> <img src="${api}/de/bild.png/@@images/image" alt="Bild"></p>`,
            ],
          },
        ],
      }),
    );
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Klima' }));
    const dialog = screen.getByRole('dialog', { name: 'Klima' });
    expect(
      within(dialog).getByRole('link', { name: 'Wetter' }),
    ).toHaveAttribute('href', '/de/wetter');
    expect(within(dialog).getByRole('img', { name: 'Bild' })).toHaveAttribute(
      'src',
      '/de/bild.png/@@images/image',
    );
  });

  it('works with tooltip routes of the wrong type', async () => {
    config.settings.glossary = {
      tooltipRoutes: '/de' as never,
    };
    show();
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
    cleanup();
    config.settings.glossary = { tooltipRoutes: [null, 42, '/de'] as never };
    show();
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
  });

  it('uses tooltip routes given as matchPath options', async () => {
    config.settings.glossary = {
      tooltipRoutes: [{ path: '/de', exact: false }],
    };
    show();
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
    cleanup();
    config.settings.glossary = {
      tooltipRoutes: [{ path: '/de', exact: true }],
    };
    const { container } = show();
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('renders plain text without a Redux store', () => {
    // volto-slate's serializeNodesToHtml renders slate text without one.
    expect(renderToStaticMarkup(<GlossaryText text="Das Klima" />)).toBe(
      '<span class="glossary-text">Das Klima</span>',
    );
  });

  describe('the wrapper of the text', () => {
    type S = ReturnType<typeof makeState> & {
      userSession?: { token: string | null };
    };
    // A store whose state the test sets, and a page that shows one text in a
    // paragraph of the caller.
    const setup = (initial: S, text: ReactNode = 'Das Klima') => {
      const store = makeStore(
        (state: S = initial, action: { type: string; state?: unknown }) =>
          action.type === 'SET' ? (action.state as S) : state,
      );
      const page = (value: ReactNode) => (
        <Provider store={store as never}>
          <main>
            <p data-testid="parent">
              <GlossaryText text={value} />
            </p>
          </main>
        </Provider>
      );
      const view = render(page(text));
      const set = (state: S) => {
        act(() => {
          store.dispatch({ type: 'SET', state });
        });
      };
      return {
        parent: screen.getByTestId('parent'),
        set,
        setText: (value: ReactNode) => view.rerender(page(value)),
        unmount: view.unmount,
      };
    };

    it('keeps one wrapper element through terms, a session change and a change of the text', async () => {
      const token = jwt({ sub: 'admin' });
      const loggedIn = (state: S): S =>
        ({
          ...state,
          userSession: { token },
          glossaryTooltipTerms: {
            ...state.glossaryTooltipTerms,
            session: 'admin',
          },
        }) as S;
      const { parent, set, setText } = setup(makeState({ loaded: false }));
      const wrapper = parent.firstChild as HTMLElement;
      const expectSameWrapper = () => {
        expect(parent.childNodes).toHaveLength(1);
        expect(parent.firstChild).toBe(wrapper);
        expect(wrapper.className).toBe('glossary-text');
      };
      expectSameWrapper();

      // Terms without a match.
      set(
        loggedIn(
          makeState({ items: [{ term: 'Wetter', definition: ['<p>w</p>'] }] }),
        ),
      );
      await act(() => Promise.resolve());
      expectSameWrapper();
      expect(wrapper.querySelector('.glossary-term')).toBeNull();

      // Terms with a match.
      set(loggedIn(makeState()));
      const button = await screen.findByRole('button', { name: 'Klima' });
      expectSameWrapper();
      expect(wrapper).toContainElement(button);

      // Logged out: the terms of the session are shown to no other session.
      set({ ...loggedIn(makeState()), userSession: { token: null } });
      await act(() => Promise.resolve());
      expectSameWrapper();
      expect(screen.queryByRole('button')).toBeNull();
      expect(wrapper.textContent).toBe('Das Klima');

      // The text changes.
      setText('Das Klima und mehr');
      expectSameWrapper();
      expect(wrapper.textContent).toBe('Das Klima und mehr');
    });

    it('keeps one wrapper element when the text becomes undefined and a string again', async () => {
      const { parent, set, setText } = setup(makeState({ loaded: false }));
      const wrapper = parent.firstChild;
      setText(undefined);
      expect(parent.innerHTML).toBe('<span class="glossary-text"></span>');
      expect(parent.firstChild).toBe(wrapper);
      setText('Das Klima');
      set(makeState());
      await screen.findByRole('button', { name: 'Klima' });
      expect(parent.childNodes).toHaveLength(1);
      expect(parent.firstChild).toBe(wrapper);
    });

    it.each(FOREIGN_REWRITES)(
      'leaves the page intact when a script %s before the terms arrive',
      async (_label, rewrite) => {
        const { parent, set, setText, unmount } = setup(
          makeState({ loaded: false }),
        );
        rewrite(parent);
        const rewritten = parent.innerHTML;
        set(makeState());
        await act(() => Promise.resolve());
        setText('Das Klima und mehr');
        await act(() => Promise.resolve());
        expect(parent.innerHTML).toBe(rewritten);
        expect(screen.queryByRole('button')).toBeNull();
        unmount();
      },
    );
  });

  it('names labels of the popover after the page language, not the browser', async () => {
    show(makeState({ locale: 'de' }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Klima' }));
    await act(() => Promise.resolve());
    expect(
      (await screen.findAllByRole('button', { name: 'Schließen' })).length,
    ).toBeGreaterThan(0);
  });
});
