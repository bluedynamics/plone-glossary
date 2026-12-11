import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route } from 'react-router-dom';
import configureStore from 'redux-mock-store';
import type { ComponentProps, ComponentType } from 'react';
import config from '@plone/volto/registry';
import { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
import DemoCard from '../../../../volto/demo/src/DemoCard';
import { makeState } from './test-utils';

const mockStore = configureStore();

// The link of the card is a link of the app, which needs a router.
function show(data: object, location = { pathname: '/de/page' }) {
  return render(
    <Provider store={mockStore(makeState())}>
      <MemoryRouter initialEntries={['/de/page']}>
        <main>
          <DemoCard data={data as ComponentProps<typeof DemoCard>['data']} />
        </main>
        <Route
          render={(route) => {
            location.pathname = route.location.pathname;
            return null;
          }}
        />
      </MemoryRouter>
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

describe('demo card', () => {
  it('links only the title and keeps the description outside the link', async () => {
    show({ title: 'Karte', description: 'Das Klima', href: '/de/ziel' });
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Karte');
    expect(links[0]).toHaveAttribute('href', '/de/ziel');
    const button = await screen.findByRole('button', { name: 'Klima' });
    expect(links[0]).not.toContainElement(button);
    expect(links[0].querySelector('[role="button"], button')).toBeNull();
    expect(document.querySelector('.demo-card__description')).toContainElement(
      button,
    );
  });

  it('links to the app path of an internal link from the backend', () => {
    show({ title: 'Karte', href: `${config.settings.apiPath}/de/ziel` });
    expect(screen.getByRole('link', { name: 'Karte' })).toHaveAttribute(
      'href',
      '/de/ziel',
    );
  });

  it('renders no link without a title but keeps the description', async () => {
    const { container } = show({ description: 'Das Klima', href: '/de/ziel' });
    await screen.findByRole('button', { name: 'Klima' });
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).toBe('Das Klima');
  });

  it('renders no link and no heading for a title of spaces', async () => {
    const { container } = show({
      title: '   ',
      description: 'Das Klima',
      href: '/de/ziel',
    });
    await screen.findByRole('button', { name: 'Klima' });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(container.querySelector('.demo-card__link')).toBeNull();
    expect(container.textContent).toBe('Das Klima');
  });

  it('renders the title as a heading without a link when the card has no target', async () => {
    const { container } = show({ title: 'Karte', description: 'Das Klima' });
    expect(
      screen.getByRole('heading', { level: 2, name: 'Karte' }),
    ).toBeTruthy();
    await screen.findByRole('button', { name: 'Klima' });
    expect(container.querySelector('a')).toBeNull();
  });

  it('shows the title without a link for the list of the object browser widget', async () => {
    // The value Volto's object browser widget stores for a link field.
    const { container } = show({
      title: 'Karte',
      description: 'Das Klima',
      href: [{ '@id': '/de/ziel', title: 'Ziel' }],
    });
    expect(
      screen.getByRole('heading', { level: 2, name: 'Karte' }),
    ).toBeTruthy();
    await screen.findByRole('button', { name: 'Klima' });
    expect(container.querySelector('a')).toBeNull();
  });

  it('follows its link inside the app', async () => {
    const location = { pathname: '/de/page' };
    show({ title: 'Karte', href: '/de/ziel' }, location);
    await userEvent.click(screen.getByRole('link', { name: 'Karte' }));
    expect(location.pathname).toBe('/de/ziel');
  });

  it('renders nothing with neither title nor description', () => {
    const { container } = show({ href: '/de/ziel' });
    expect(container.querySelector('main')?.innerHTML).toBe('');
  });
});
