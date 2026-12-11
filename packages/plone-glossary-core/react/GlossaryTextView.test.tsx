import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, version as reactVersion, type ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createMatcher, type Matcher } from '../core';
import { ActivationContext, createActivationRegistry } from './activation';
import { GlossaryTextView } from './GlossaryTextView';
import type { GlossaryTriggerProps } from './GlossaryTrigger';
import { expectNoA11yViolations, FOREIGN_REWRITES, shave } from './test-utils';

const m = createMatcher([{ term: 'Klima', definition: ['<p>d</p>'] }]);
const inMain = (ui: React.ReactElement) => render(<main>{ui}</main>);

let consoleError: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error');
  consoleWarn = vi.spyOn(console, 'warn');
});

afterEach(() => {
  cleanup();
  expect(consoleError).not.toHaveBeenCalled();
  expect(consoleWarn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

const flush = () => act(() => Promise.resolve());

describe('GlossaryTextView', () => {
  it('passes non-string text through unchanged, without a wrapper', () => {
    const node = <em data-testid="x">Klima</em>;
    const { container } = inMain(<GlossaryTextView text={node} matcher={m} />);
    expect(screen.getByTestId('x').tagName).toBe('EM');
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('main')!.innerHTML).toBe(
      '<em data-testid="x">Klima</em>',
    );
  });

  it.each([
    ['an array', ['Das ', 'Klima'], 'Das Klima'],
    ['a number', 42, '42'],
  ])('passes %s through unchanged, without a wrapper', (_label, text, html) => {
    const { container } = inMain(<GlossaryTextView text={text} matcher={m} />);
    expect(container.querySelector('main')!.innerHTML).toBe(html);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['true', true],
    ['false', false],
  ])(
    'renders the empty wrapper for %s, which React renders as nothing',
    (_label, text) => {
      const { container } = inMain(
        <GlossaryTextView text={text} matcher={m} />,
      );
      expect(container.querySelector('main')!.innerHTML).toBe(
        '<span class="glossary-text"></span>',
      );
    },
  );

  it('renders plain text without a matcher', () => {
    const { container } = inMain(
      <GlossaryTextView text="Das Klima" matcher={null} />,
    );
    expect(container.textContent).toBe('Das Klima');
    expect(container.querySelector('.glossary-term')).toBeNull();
  });

  it('keeps line breaks', () => {
    const { container } = inMain(
      <GlossaryTextView text={'a\nb'} matcher={m} />,
    );
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.textContent).toBe('ab');
  });

  it('treats \\r\\n as one line break', () => {
    const { container } = inMain(
      <GlossaryTextView text={'a\r\nb'} matcher={m} />,
    );
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.textContent).toBe('ab');
    expect(container.textContent).not.toContain('\r');
  });

  it.each([
    ['\\n', '\n'],
    ['\\r\\n', '\r\n'],
  ])(
    'keeps a line break (%s) inside an occurrence, inactive and active',
    async (_label, lineBreak) => {
      const both = createMatcher([
        { term: 'Climate Change', definition: ['<p>c</p>'] },
      ]);
      const text = `Das Climate${lineBreak}Change hier`;
      const plain = render(<GlossaryTextView text={text} matcher={null} />);
      const plainHTML = plain.container.innerHTML;
      plain.unmount();
      expect(plainHTML).toBe(
        '<span class="glossary-text">Das Climate<br>Change hier</span>',
      );

      const { container } = inMain(
        <GlossaryTextView text={text} matcher={both} />,
      );
      const wrapper = container.querySelector('.glossary-term')!;
      expect(wrapper.className).toBe('glossary-term');
      expect(wrapper.innerHTML).toBe('Climate<br>Change');
      expect(container.querySelector('main')!.textContent).toBe(
        'Das ClimateChange hier',
      );

      // The words with a space between them, as the plain text reads.
      const button = await screen.findByRole('button', {
        name: 'Climate Change',
      });
      expect(wrapper.classList.contains('glossary-term--active')).toBe(true);
      expect(button.innerHTML).toBe('Climate<br>Change');
      expect(container.querySelector('main')!.textContent).toBe(
        'Das ClimateChange hier',
      );
      await expectNoA11yViolations(container);
      await userEvent.setup().click(button);
      expect(
        screen.getByRole('dialog', { name: 'Climate Change' }),
      ).toBeInTheDocument();
      await expectNoA11yViolations(document.body);
    },
  );

  it('renders a line break inside an occurrence as a br on the server', async () => {
    const both = createMatcher([
      { term: 'Climate Change', definition: ['<p>c</p>'] },
    ]);
    const html = renderToString(
      <GlossaryTextView text={'Das Climate\nChange hier'} matcher={both} />,
    );
    expect(html).toContain(
      '<span class="glossary-term">Climate<br/>Change</span>',
    );
    // The server's HTML is the inactive state.
    const main = document.createElement('main');
    main.innerHTML = html;
    document.body.append(main);
    onTestFinished(() => main.remove());
    await expectNoA11yViolations(main);
  });

  it('renders an empty wrapper for an empty string, so a later text goes into it', () => {
    const { container } = inMain(<GlossaryTextView text="" matcher={m} />);
    expect(container.querySelector('main')!.innerHTML).toBe(
      '<span class="glossary-text"></span>',
    );
  });

  it('keeps whitespace-only text', () => {
    const { container } = inMain(<GlossaryTextView text="  " matcher={m} />);
    expect(container.textContent).toBe('  ');
  });

  it('renders an occurrence as inactive text first, then as a button', async () => {
    const { container } = inMain(
      <GlossaryTextView text="Das Klima" matcher={m} />,
    );
    const wrapper = container.querySelector('.glossary-term')!;
    expect(wrapper.textContent).toBe('Klima');
    expect(wrapper.className).toBe('glossary-term');
    expect(wrapper.innerHTML).toBe('Klima');
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
    expect(container.textContent).toBe('Das Klima');
  });

  it('keeps the same wrapper element when it becomes active', async () => {
    const { container } = inMain(
      <GlossaryTextView text="Das Klima" matcher={m} />,
    );
    const wrapper = container.querySelector('.glossary-term')!;
    expect(wrapper.classList.contains('glossary-term--active')).toBe(false);
    const button = await screen.findByRole('button', { name: 'Klima' });
    expect(container.querySelectorAll('.glossary-term')).toHaveLength(1);
    expect(container.querySelector('.glossary-term')).toBe(wrapper);
    expect(wrapper.isConnected).toBe(true);
    expect(wrapper.classList.contains('glossary-term--active')).toBe(true);
    expect(wrapper.contains(button)).toBe(true);
    expect(button.classList.contains('glossary-term__trigger')).toBe(true);
  });

  it('renders the same markup on the server and on the first client render', async () => {
    const ui = <GlossaryTextView text="Das Klima" matcher={m} />;
    const html = renderToString(ui);
    expect(html).toBe(
      '<span class="glossary-text">Das <span class="glossary-term">Klima</span></span>',
    );
    expect(html).not.toContain('role="button"');
    expect(html).not.toContain('glossary-term__trigger');

    // The browser takes over the server's elements, wrapper included, with
    // no hydration warning (the console spies), and then activates.
    const main = document.createElement('main');
    main.innerHTML = html;
    document.body.append(main);
    onTestFinished(() => main.remove());
    const wrapper = main.firstChild;
    let root: Root | undefined;
    act(() => {
      root = hydrateRoot(main, ui);
    });
    onTestFinished(() => act(() => root?.unmount()));
    expect(main.firstChild).toBe(wrapper);
    const button = await screen.findByRole('button', { name: 'Klima' });
    expect(main.firstChild).toBe(wrapper);
    expect(wrapper).toContainElement(button);
  });

  it('renders the same markup on the server and in the browser without a matcher', () => {
    const ui = <GlossaryTextView text={'Das Klima\nhier'} matcher={null} />;
    const html = renderToString(ui);
    expect(html).toBe('<span class="glossary-text">Das Klima<br/>hier</span>');
    const { container } = render(ui);
    expect(container.innerHTML).toBe(
      '<span class="glossary-text">Das Klima<br>hier</span>',
    );
  });

  it('leaves occurrences inside a link inactive', async () => {
    const { container } = render(
      <main>
        <a href="/x">
          <GlossaryTextView text="Das Klima" matcher={m} />
        </a>
      </main>,
    );
    await flush();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('.glossary-term--active')).toBeNull();
    expect(container.querySelector('.glossary-term')!.textContent).toBe(
      'Klima',
    );
  });

  it('gives two instances with the same text their own occurrences', async () => {
    inMain(
      <>
        <p>
          <GlossaryTextView text="Das Klima" matcher={m} />
        </p>
        <p>
          <GlossaryTextView text="Das Klima" matcher={m} />
        </p>
      </>,
    );
    expect(
      await screen.findAllByRole('button', { name: 'Klima' }),
    ).toHaveLength(2);
  });

  it('uses the trigger component passed in', async () => {
    const Stub = () => <i data-testid="stub" />;
    inMain(
      <GlossaryTextView text="Das Klima" matcher={m} TriggerComponent={Stub} />,
    );
    expect(await screen.findByTestId('stub')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('matches each text run on its own, also where formatting splits a word', async () => {
    const both = createMatcher([
      { term: 'Klima', definition: ['<p>k</p>'] },
      { term: 'Klimawandel', definition: ['<p>w</p>'] },
    ]);
    const { container } = inMain(
      <p>
        <strong>
          <GlossaryTextView text="Klima" matcher={both} />
        </strong>
        <GlossaryTextView text="wandel" matcher={both} />
      </p>,
    );
    // The reader sees "Klimawandel"; the first run alone is the word "Klima".
    expect(
      await screen.findByRole('button', { name: 'Klima' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Klimawandel' })).toBeNull();
    expect(container.textContent).toBe('Klimawandel');
  });

  it('registers each occurrence once and keeps one popover open in StrictMode', async () => {
    const registry = createActivationRegistry();
    const live = new Set<object>();
    const register = registry.register.bind(registry);
    registry.register = (key, element) => {
      const token = {};
      live.add(token);
      const unregister = register(key, element);
      return () => {
        live.delete(token);
        unregister();
      };
    };
    render(
      <StrictMode>
        <ActivationContext.Provider value={registry}>
          <main>
            <GlossaryTextView text="Das Klima und das Klima" matcher={m} />
          </main>
        </ActivationContext.Provider>
      </StrictMode>,
    );
    const triggers = await screen.findAllByRole('button', { name: 'Klima' });
    expect(triggers).toHaveLength(2);
    expect(live.size).toBe(2);
    const user = userEvent.setup();
    await user.click(triggers[0]);
    await user.click(triggers[1]);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('keeps headings, table cells, lists and right-to-left text accessible', async () => {
    const arabic = createMatcher([
      { term: 'المناخ', definition: ['<p>م</p>'] },
    ]);
    const { container } = render(
      <main>
        <h2>
          <GlossaryTextView text="Das Klima" matcher={m} />
        </h2>
        <table>
          <tbody>
            <tr>
              <td>
                <GlossaryTextView text="Klima" matcher={m} />
              </td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <GlossaryTextView text="Klima" matcher={m} />
          </li>
        </ul>
        <p dir="rtl" lang="ar">
          <GlossaryTextView text="تغير المناخ مهم" matcher={arabic} />
        </p>
      </main>,
    );
    expect(
      await screen.findAllByRole('button', { name: 'Klima' }),
    ).toHaveLength(3);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Das Klima' }),
    ).toContainElement(screen.getAllByRole('button', { name: 'Klima' })[0]);
    expect(container.querySelector('td [role="button"]')).not.toBeNull();
    expect(container.querySelector('li [role="button"]')).not.toBeNull();
    const rtl = screen.getByRole('button', { name: 'المناخ' });
    expect(rtl.closest('p')).toHaveAttribute('dir', 'rtl');
    await expectNoA11yViolations(container);
    await userEvent.setup().click(rtl);
    expect(screen.getByRole('dialog', { name: 'المناخ' })).toBeInTheDocument();
    await expectNoA11yViolations(document.body);
  });

  it('renders a term segment without definitions as plain text', async () => {
    const empty: Matcher = {
      match: (text) => [{ type: 'term', text, key: text, definitions: [] }],
    };
    const broken = {
      match: (text: string) => [{ type: 'term', text, key: text }],
    } as unknown as Matcher;
    const { container } = inMain(
      <>
        <GlossaryTextView text="Klima" matcher={empty} />
        <GlossaryTextView text="Wetter" matcher={broken} />
      </>,
    );
    await flush();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('.glossary-term')).toBeNull();
    expect(container.textContent).toBe('KlimaWetter');
  });

  it('closes an open popover when its occurrence stops being the first', async () => {
    const registry = createActivationRegistry();
    registry.configure({ matchOnlyFirstOccurrence: true });
    const ui = (before: boolean) => (
      <ActivationContext.Provider value={registry}>
        <main>
          {before && (
            <p>
              <GlossaryTextView text="Klima vorher" matcher={m} />
            </p>
          )}
          <p>
            <GlossaryTextView text="Das Klima" matcher={m} />
          </p>
        </main>
      </ActivationContext.Provider>
    );
    const view = render(ui(false));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Klima' }));
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    // Content above loads later and holds an earlier occurrence of the term.
    view.rerender(ui(true));
    await flush();
    const [first, second] = [
      ...document.querySelectorAll('main .glossary-term'),
    ];
    expect(first.classList.contains('glossary-term--active')).toBe(true);
    expect(second.classList.contains('glossary-term--active')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    // The focus was in the popover, which is gone with its trigger.
    expect(document.activeElement).toBe(document.body);
  });

  describe('the wrapper of the text', () => {
    const inParagraph = (
      text: ReactNode,
      matcher: Matcher | null,
      after?: string,
    ) => (
      <main>
        <p data-testid="parent">
          <GlossaryTextView text={text} matcher={matcher} />
          {after}
        </p>
      </main>
    );

    it('keeps one wrapper element through every change of terms and text', async () => {
      const elsewhere = createMatcher([
        { term: 'Wetter', definition: ['<p>w</p>'] },
      ]);
      const view = render(inParagraph('Das Klima', null));
      const parent = screen.getByTestId('parent');
      const wrapper = parent.firstChild as HTMLElement;
      // The wrapper is the only node the text view puts into the caller's
      // element, and it stays the same element.
      const expectSameWrapper = () => {
        expect(parent.childNodes).toHaveLength(1);
        expect(parent.firstChild).toBe(wrapper);
        expect(wrapper.tagName).toBe('SPAN');
        expect(wrapper.className).toBe('glossary-text');
      };
      expectSameWrapper();
      expect(wrapper.textContent).toBe('Das Klima');

      // Terms without a match.
      view.rerender(inParagraph('Das Klima', elsewhere));
      await flush();
      expectSameWrapper();
      expect(wrapper.querySelector('.glossary-term')).toBeNull();

      // Terms with a match.
      view.rerender(inParagraph('Das Klima', m));
      const button = await screen.findByRole('button', { name: 'Klima' });
      expectSameWrapper();
      expect(wrapper).toContainElement(button);

      // The terms go away again, as after a change of the session.
      view.rerender(inParagraph('Das Klima', null));
      await flush();
      expectSameWrapper();
      expect(screen.queryByRole('button')).toBeNull();
      expect(wrapper.textContent).toBe('Das Klima');

      // The text changes, also to an empty text and back.
      view.rerender(inParagraph('Das Wetter', m));
      expectSameWrapper();
      expect(wrapper.textContent).toBe('Das Wetter');
      view.rerender(inParagraph('', m));
      expectSameWrapper();
      expect(wrapper.textContent).toBe('');
      view.rerender(inParagraph('Das Klima', m));
      expect(
        await screen.findByRole('button', { name: 'Klima' }),
      ).toBeInTheDocument();
      expectSameWrapper();
    });

    it.each(FOREIGN_REWRITES)(
      'leaves the page intact when a script %s before the terms arrive',
      async (_label, rewrite) => {
        const view = render(inParagraph('Das Klima', null));
        const parent = screen.getByTestId('parent');
        rewrite(parent);
        const rewritten = parent.innerHTML;

        // The terms arrive, then the text changes: React updates the
        // wrapper the script took out, the script's text stays.
        view.rerender(inParagraph('Das Klima', m));
        await flush();
        view.rerender(inParagraph('Das Klima und das Wetter', m));
        await flush();
        expect(parent.innerHTML).toBe(rewritten);
        expect(screen.queryByRole('button')).toBeNull();

        // No error, also when the caller's element goes away with it.
        view.unmount();
      },
    );

    it.each(FOREIGN_REWRITES)(
      'leaves the page intact when a script %s after the triggers are active',
      async (_label, rewrite) => {
        const view = render(inParagraph('Das Klima', m));
        await screen.findByRole('button', { name: 'Klima' });
        const parent = screen.getByTestId('parent');
        rewrite(parent);
        const rewritten = parent.innerHTML;
        // The activation registry sees the change in the next frame.
        await act(
          () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );

        // The terms go away, then come back with another text.
        view.rerender(inParagraph('Das Klima', null));
        await flush();
        view.rerender(inParagraph('Das Klima und das Wetter', m));
        await flush();
        expect(parent.innerHTML).toBe(rewritten);
        expect(screen.queryByRole('button')).toBeNull();
        view.unmount();
      },
    );

    it('keeps one wrapper element when the text changes between a string and nothing', async () => {
      const view = render(inParagraph('Das Klima', m));
      const parent = screen.getByTestId('parent');
      const wrapper = parent.firstChild;
      await screen.findByRole('button', { name: 'Klima' });
      const steps: [ReactNode, string][] = [
        [undefined, ''],
        ['Das Klima', 'Das Klima'],
        [null, ''],
        [false, ''],
        [true, ''],
        ['Das Wetter', 'Das Wetter'],
      ];
      for (const [text, shown] of steps) {
        view.rerender(inParagraph(text, m));
        await flush();
        expect(parent.childNodes).toHaveLength(1);
        expect(parent.firstChild).toBe(wrapper);
        expect(wrapper?.textContent).toBe(shown);
      }
    });

    // Cases that broke while a text of `undefined` rendered nothing: its
    // first string inserted the wrapper into the caller's element, and a
    // string that became `undefined` removed it.
    describe.each(FOREIGN_REWRITES)(
      'leaves the page intact when a script %s and the text then',
      (_label, rewrite) => {
        it.each([
          ['becomes a string', undefined, 'Das Klima', undefined],
          [
            'becomes a string before a sibling',
            undefined,
            'Das Klima',
            ' danach',
          ],
          ['becomes undefined', 'Das Klima', undefined, undefined],
        ])('%s', async (_case, before, after, sibling) => {
          const view = render(inParagraph(before, null, sibling));
          const parent = screen.getByTestId('parent');
          rewrite(parent);
          const rewritten = parent.innerHTML;
          view.rerender(inParagraph(after, m, sibling));
          await flush();
          expect(parent.innerHTML).toBe(rewritten);
          view.unmount();
        });
      },
    );

    it('fails when a script is applied to the wrapper itself and the terms arrive (documented limit)', () => {
      // React owns the content of the wrapper; the script removed its nodes.
      consoleError.mockImplementation(() => {});
      const view = render(inParagraph('Das Klima und mehr', null));
      shave(screen.getByTestId('parent').firstElementChild!, 1);
      expect(() => view.rerender(inParagraph('Das Klima und mehr', m))).toThrow(
        'The node to be removed is not a child of this node.',
      );
      consoleError.mockReset();
    });

    it('writes the whole text back when a script edits the text inside the wrapper (documented limit)', async () => {
      const view = render(inParagraph('Das Klima und mehr', null));
      const wrapper = screen.getByTestId('parent').firstElementChild!;
      wrapper.firstChild!.nodeValue = 'Das Kl…';
      view.rerender(inParagraph('Das Klima und mehr', m));
      await screen.findByRole('button', { name: 'Klima' });
      expect(wrapper.textContent).toBe('Das Klima und mehr');
    });

    it.each([
      ['removes only the text', null],
      ['changes the text to an element', <em key="em">Klima</em>],
    ])(
      'fails when the caller then %s and keeps the rewritten element (documented limit)',
      (_label, replacement) => {
        // React removes the wrapper it put into the caller's element, but
        // the script has taken it out already. React throws.
        consoleError.mockImplementation(() => {});
        const ui = (replaced: boolean) => (
          <main>
            <p data-testid="parent">
              {replaced ? (
                replacement && (
                  <GlossaryTextView text={replacement} matcher={null} />
                )
              ) : (
                <GlossaryTextView text="Das Klima" matcher={null} />
              )}
            </p>
          </main>
        );
        const view = render(ui(false));
        FOREIGN_REWRITES[0][1](screen.getByTestId('parent'));
        expect(() => view.rerender(ui(true))).toThrow(
          'The node to be removed is not a child of this node.',
        );
        // React 18 also logs the error with console.error. React 19 logs
        // nothing inside act(): it hands the error to act(), which throws it.
        const logged = consoleError.mock.calls.map(([first]) => String(first));
        if (reactVersion.startsWith('18.')) {
          expect(logged[0]).toContain(
            'The node to be removed is not a child of this node.',
          );
        } else {
          expect(logged).toEqual([]);
        }
        consoleError.mockReset();
      },
    );
  });

  it('passes text, term, definitions and showTermHeading on to the trigger', async () => {
    const received: GlossaryTriggerProps[] = [];
    const Stub = (props: GlossaryTriggerProps) => {
      received.push(props);
      return <i data-testid="stub" />;
    };
    inMain(
      <GlossaryTextView
        text="Das Klima"
        matcher={m}
        showTermHeading
        TriggerComponent={Stub}
      />,
    );
    await screen.findByTestId('stub');
    expect(received.at(-1)).toEqual({
      text: 'Klima',
      term: 'Klima',
      definitions: ['<p>d</p>'],
      showTermHeading: true,
    });
  });
});
