import { cleanup, render, screen } from '@testing-library/react';
import { useLocale } from 'react-aria-components';
import { createMatcherCache, type GlossaryTerm } from '../core';
import { LocalizedGlossaryText } from './LocalizedGlossaryText';
import type { GlossaryTriggerProps } from './GlossaryTrigger';

const ITEMS: GlossaryTerm[] = [{ term: 'Klima', definition: ['<p>d</p>'] }];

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

const base = {
  caseSensitive: false,
  showTermHeading: false,
  locale: 'de' as string | undefined,
};

function Marked({ text, showTermHeading }: GlossaryTriggerProps) {
  const { locale } = useLocale();
  return (
    <b data-testid="trigger" data-heading={String(showTermHeading)}>
      {text}:{locale}
    </b>
  );
}

describe('LocalizedGlossaryText', () => {
  it('keeps the same span.glossary-text element as items arrive and go', () => {
    const getMatcher = createMatcherCache((html) => html);
    const { container, rerender } = render(
      <LocalizedGlossaryText
        {...base}
        text="Das Klima"
        items={null}
        getMatcher={getMatcher}
      />,
    );
    const wrapper = container.querySelector('span.glossary-text');
    expect(wrapper).not.toBeNull();
    rerender(
      <LocalizedGlossaryText
        {...base}
        text="Das Klima"
        items={ITEMS}
        getMatcher={getMatcher}
      />,
    );
    expect(container.querySelector('span.glossary-term')).not.toBeNull();
    expect(container.querySelector('span.glossary-text')).toBe(wrapper);
    rerender(
      <LocalizedGlossaryText
        {...base}
        text="Das Klima"
        items={null}
        getMatcher={getMatcher}
      />,
    );
    expect(container.querySelector('span.glossary-term')).toBeNull();
    expect(container.querySelector('span.glossary-text')).toBe(wrapper);
  });

  it('builds the matcher once per items and case option', () => {
    const inner = createMatcherCache((html) => html);
    const getMatcher = vi.fn(inner);
    const ui = (
      <LocalizedGlossaryText
        {...base}
        text="Das Klima"
        items={ITEMS}
        getMatcher={getMatcher}
      />
    );
    const { rerender } = render(ui);
    rerender(ui);
    rerender(ui);
    expect(getMatcher).toHaveBeenCalledTimes(1);
    expect(getMatcher).toHaveBeenCalledWith(ITEMS, false);
  });

  it('renders each occurrence with the trigger component and its options', async () => {
    const { container } = render(
      <main>
        <LocalizedGlossaryText
          {...base}
          showTermHeading
          text="Klima und Klima"
          items={ITEMS}
          getMatcher={createMatcherCache((html) => html)}
          TriggerComponent={Marked}
        />
      </main>,
    );
    const triggers = await screen.findAllByTestId('trigger');
    expect(triggers).toHaveLength(2);
    expect(container.querySelectorAll('span.glossary-term')).toHaveLength(2);
    for (const trigger of triggers) {
      expect(trigger.dataset['heading']).toBe('true');
    }
  });

  it.each([
    ['de', 'de'],
    [undefined, 'en-US'],
  ])('gives the trigger the locale %s', async (locale, expected) => {
    render(
      <main>
        <LocalizedGlossaryText
          {...base}
          locale={locale}
          text="Klima"
          items={ITEMS}
          getMatcher={createMatcherCache((html) => html)}
          TriggerComponent={Marked}
        />
      </main>,
    );
    expect((await screen.findByTestId('trigger')).textContent).toBe(
      `Klima:${expected}`,
    );
  });
});
