import { cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import type { ComponentProps, ComponentType } from 'react';
import config from '@plone/volto/registry';
import { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
import { expectNoA11yViolations } from '@bluedynamics/plone-glossary-core/react/test-utils';
import QuoteView from '../../../../volto/demo/src/QuoteView';
import { makeState } from './test-utils';

// The block of the guide "Show tooltips in your own block".
const mockStore = configureStore();

function show(data: object) {
  return render(
    <Provider store={mockStore(makeState())}>
      <main>
        <QuoteView data={data as ComponentProps<typeof QuoteView>['data']} />
      </main>
    </Provider>,
  );
}

beforeEach(() => {
  config.registerComponent({
    name: 'GlossaryTrigger',
    component: GlossaryTrigger as ComponentType,
  });
});

afterEach(() => {
  cleanup();
  delete config.settings.glossary;
});

describe('demo quote block', () => {
  it('renders the quote with tooltips and the source as caption', async () => {
    const { container } = show({
      '@type': 'quote',
      quote: 'Das Klima wandelt sich.',
      source: 'Eine Leserin',
    });
    const button = await screen.findByRole('button', { name: 'Klima' });
    expect(container.querySelector('blockquote')).toContainElement(button);
    expect(container.querySelector('figcaption')?.textContent).toBe(
      'Eine Leserin',
    );
    await expectNoA11yViolations(container);
  });

  it('leaves out fields that are not text', () => {
    const { container } = show({ '@type': 'quote', quote: 42, source: {} });
    expect(container.querySelector('blockquote')?.textContent).toBe('');
    expect(container.querySelector('figcaption')).toBeNull();
  });
});
