import { cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import configureStore from 'redux-mock-store';
import type { ComponentType } from 'react';
import type { ConfigType } from '@plone/registry';
import config from '@plone/volto/registry';
import {
  ActivationContext,
  createActivationRegistry,
  GlossaryTrigger,
} from '@bluedynamics/plone-glossary-core/react';
import NoTooltips from '../../../../volto/demo/src/NoTooltips';
import tooltipArea from '../../../../volto/demo/src/tooltipArea';
import GlossaryTermsLoader from './GlossaryTermsLoader';
import GlossaryText from './GlossaryText';
import { makeState } from './test-utils';

// The component and the setting of the guide "Choose where tooltips appear",
// rendered through the package as Volto renders them.
const mockStore = configureStore();

const content = {
  '@components': {
    navroot: { navroot: { '@id': 'http://localhost:8080/Plone/de' } },
  },
};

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

describe('demo component NoTooltips', () => {
  it('keeps the terms of its children plain text', async () => {
    const { container } = render(
      <Provider store={mockStore(makeState())}>
        <main>
          <p>
            <GlossaryText text="Das Klima draußen." />
          </p>
          <NoTooltips>
            <p>
              <GlossaryText text="Das Klima drinnen." />
            </p>
          </NoTooltips>
        </main>
      </Provider>,
    );
    const button = await screen.findByRole('button', { name: 'Klima' });
    expect(screen.getAllByRole('button')).toEqual([button]);
    const inside = container.querySelector(
      '[data-glossary="off"] .glossary-term',
    );
    expect(inside).toHaveTextContent('Klima');
    expect(inside).not.toHaveClass('glossary-term--active');
  });
});

describe('demo setting tooltipArea', () => {
  it('adds the footer to the area of tooltips and keeps main', async () => {
    tooltipArea(config as unknown as ConfigType);
    expect(config.settings.glossary).toMatchObject({
      tooltipRootSelector: 'main, #footer',
    });
    const { container } = render(
      <ActivationContext.Provider value={createActivationRegistry()}>
        <Provider store={mockStore(makeState())}>
          <GlossaryTermsLoader pathname="/de/page" content={content} />
          <main>
            <GlossaryText text="Das Klima im Inhalt." />
          </main>
          <footer id="footer">
            <GlossaryText text="Das Klima im Fuß." />
          </footer>
          <aside>
            <GlossaryText text="Das Klima daneben." />
          </aside>
        </Provider>
      </ActivationContext.Provider>,
    );
    expect(
      await screen.findAllByRole('button', { name: 'Klima' }),
    ).toHaveLength(2);
    expect(container.querySelector('main [role="button"]')).not.toBeNull();
    expect(container.querySelector('#footer [role="button"]')).not.toBeNull();
    expect(container.querySelector('aside .glossary-term')).not.toHaveClass(
      'glossary-term--active',
    );
  });
});
