import { act, cleanup, render, screen } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { publishTerms, useLoadedTerms, type LoadedTerms } from './termsStore';
import { ITEMS } from './test-utils';

const terms: LoadedTerms = { path: '/en', session: undefined, items: ITEMS };

function Show() {
  const loaded = useLoadedTerms();
  return <p data-testid="loaded">{loaded ? loaded.path : 'none'}</p>;
}

afterEach(() => {
  cleanup();
  publishTerms(null);
});

describe('the store of the loaded terms', () => {
  it('holds nothing at first', () => {
    render(<Show />);
    expect(screen.getByTestId('loaded')).toHaveTextContent('none');
  });

  it('gives what was published last, and tells its readers', () => {
    render(<Show />);
    act(() => publishTerms(terms));
    expect(screen.getByTestId('loaded')).toHaveTextContent('/en');
    act(() => publishTerms(null));
    expect(screen.getByTestId('loaded')).toHaveTextContent('none');
  });

  // Terms that an earlier page of the tab loaded are in the store when the
  // next document hydrates: the server and the hydrating render must both
  // render without them, or React reports a hydration error.
  it('gives nothing in the server render and in the hydrating render', async () => {
    publishTerms(terms);
    const html = renderToString(<Show />);
    expect(html).toContain('none');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);
    const onRecoverableError = vi.fn();
    const seen: string[] = [];
    function Watch() {
      const loaded = useLoadedTerms();
      seen.push(loaded ? loaded.path : 'none');
      return <p data-testid="loaded">{loaded ? loaded.path : 'none'}</p>;
    }
    const root = await act(async () =>
      hydrateRoot(container, <Watch />, { onRecoverableError }),
    );
    expect(seen[0]).toBe('none');
    expect(container).toHaveTextContent('/en');
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });
});
