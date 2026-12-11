import { renderToString } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import configureStore from 'redux-mock-store';
import type { ComponentType, ReactElement } from 'react';
import config from '@plone/volto/registry';
import { GlossaryTrigger } from '@bluedynamics/plone-glossary-core/react';
import GlossaryText from './GlossaryText';
import GlossaryView from './views/GlossaryView';
import { IntlProvider, makeState } from './test-utils';

// These snapshots pin the HTML that the server renders: hydration and the
// page without JavaScript depend on it. A difference is a regression.

const mockStore = configureStore();
const api = () => config.settings.apiPath;

/**
 * Renders on the server. react-redux warns about useLayoutEffect because
 * jsdom provides a window; anything else that is logged fails the test.
 */
function serverRender(element: ReactElement) {
  const messages: string[] = [];
  const error = vi.spyOn(console, 'error').mockImplementation((...args) => {
    messages.push(String(args[0]));
  });
  const warn = vi.spyOn(console, 'warn');
  try {
    const html = renderToString(element);
    expect(messages.filter((m) => !m.includes('useLayoutEffect'))).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    return html;
  } finally {
    error.mockRestore();
    warn.mockRestore();
  }
}

beforeEach(() => {
  config.registerComponent({
    name: 'GlossaryTrigger',
    component: GlossaryTrigger as ComponentType,
  });
});

afterEach(() => {
  delete config.settings.glossary;
});

describe('the server-rendered text', () => {
  const text = 'Plone is a CMS. plone again.';
  const render = (loaded: boolean) =>
    serverRender(
      <Provider
        store={mockStore(
          makeState({
            pathname: '/page',
            navroot: '',
            contentNavroot: '',
            locale: 'en',
            loaded,
            items: loaded
              ? [
                  {
                    term: 'Plone',
                    definition: [
                      `<p>A CMS, see <a href="${api()}/about">about</a></p>`,
                    ],
                  },
                ]
              : [],
          }),
        )}
      >
        <GlossaryText text={text} />
      </Provider>,
    );

  it('wraps the terms', () => {
    expect(render(true)).toMatchInlineSnapshot(
      `"<span class="glossary-text"><span class="glossary-term">Plone</span> is a CMS. <span class="glossary-term">plone</span> again.</span>"`,
    );
  });

  it('wraps the text when no terms are loaded', () => {
    expect(render(false)).toMatchInlineSnapshot(
      `"<span class="glossary-text">Plone is a CMS. plone again.</span>"`,
    );
  });
});

describe('the server-rendered glossary view', () => {
  const entry = (
    title: string,
    definitions: string[],
    terms: string[] = [],
  ) => ({
    '@id': `${api()}/glossary/${title.toLowerCase()}`,
    id: title.toLowerCase(),
    title,
    terms,
    description: '',
    definitions,
  });
  const items = () => ({
    A: [
      entry(
        'Apple',
        [
          `<p>A fruit, see <a href="${api()}/glossary/pear">pear</a></p>`,
          '<p>A company</p>',
        ],
        ['apples'],
      ),
    ],
    Z: [entry('Zebra', ['<p>A striped animal</p>'])],
    Ä: [entry('Äpfel', ['<p>Plural of apple</p>'])],
  });
  const content = () => ({
    '@id': `${api()}/glossary`,
    title: 'Glossary',
    description: 'Terms',
  });
  const render = (glossaryTerms: object) =>
    serverRender(
      <Provider store={mockStore({ glossaryTerms })}>
        <IntlProvider locale="en" messages={{}}>
          <MemoryRouter>
            <GlossaryView
              content={content()}
              location={{ pathname: '/glossary' }}
            />
          </MemoryRouter>
        </IntlProvider>
      </Provider>,
    );
  const loaded = () => ({
    path: '/glossary',
    items: items(),
    loading: false,
    loaded: true,
    error: null,
  });

  it('lists the groups', () => {
    expect(render(loaded())).toMatchInlineSnapshot(
      `"<div class="ui container view-wrapper glossary-view"><article id="content"><header><h1 class="documentFirstHeading">Glossary</h1><p class="documentDescription">Terms</p></header><nav class="glossary-alphabet" aria-label="Glossary index"><a class="matched" href="#glossary-letter-A">A</a><span class="unmatched">B</span><span class="unmatched">C</span><span class="unmatched">D</span><span class="unmatched">E</span><span class="unmatched">F</span><span class="unmatched">G</span><span class="unmatched">H</span><span class="unmatched">I</span><span class="unmatched">J</span><span class="unmatched">K</span><span class="unmatched">L</span><span class="unmatched">M</span><span class="unmatched">N</span><span class="unmatched">O</span><span class="unmatched">P</span><span class="unmatched">Q</span><span class="unmatched">R</span><span class="unmatched">S</span><span class="unmatched">T</span><span class="unmatched">U</span><span class="unmatched">V</span><span class="unmatched">W</span><span class="unmatched">X</span><span class="unmatched">Y</span><a class="matched" href="#glossary-letter-Z">Z</a><a class="matched" href="#glossary-letter-Ä">Ä</a></nav><section id="content-core" class="glossary" tabindex="-1"><div class="glossary-status" role="status"></div><div class="glossary-letter"><h2 id="glossary-letter-A" tabindex="-1">A</h2><article class="term"><h3><a href="/glossary/apple">Apple</a><span class="variants"> <!-- -->apples</span></h3><div class="definition"><ol><li><p>A fruit, see <a href="/glossary/pear">pear</a></p></li><li><p>A company</p></li></ol></div></article></div><div class="glossary-letter"><h2 id="glossary-letter-Z" tabindex="-1">Z</h2><article class="term"><h3><a href="/glossary/zebra">Zebra</a></h3><div class="definition"><p>A striped animal</p></div></article></div><div class="glossary-letter"><h2 id="glossary-letter-Ä" tabindex="-1">Ä</h2><article class="term"><h3><a href="/glossary/äpfel">Äpfel</a></h3><div class="definition"><p>Plural of apple</p></div></article></div></section></article></div>"`,
    );
  });

  it('shows the message after a failed request', () => {
    expect(
      render({
        path: '/glossary',
        items: {},
        loading: false,
        loaded: true,
        error: true,
      }),
    ).toMatchInlineSnapshot(
      `"<div class="ui container view-wrapper glossary-view"><article id="content"><header><h1 class="documentFirstHeading">Glossary</h1><p class="documentDescription">Terms</p></header><nav class="glossary-alphabet" aria-label="Glossary index"><span class="unmatched">A</span><span class="unmatched">B</span><span class="unmatched">C</span><span class="unmatched">D</span><span class="unmatched">E</span><span class="unmatched">F</span><span class="unmatched">G</span><span class="unmatched">H</span><span class="unmatched">I</span><span class="unmatched">J</span><span class="unmatched">K</span><span class="unmatched">L</span><span class="unmatched">M</span><span class="unmatched">N</span><span class="unmatched">O</span><span class="unmatched">P</span><span class="unmatched">Q</span><span class="unmatched">R</span><span class="unmatched">S</span><span class="unmatched">T</span><span class="unmatched">U</span><span class="unmatched">V</span><span class="unmatched">W</span><span class="unmatched">X</span><span class="unmatched">Y</span><span class="unmatched">Z</span></nav><section id="content-core" class="glossary" tabindex="-1"><div class="glossary-status" role="status"><p>The glossary terms could not be loaded.</p></div><button type="button" class="glossary-retry">Try again</button></section></article></div>"`,
    );
  });

  it('leaves out the letter navigation when it is switched off', () => {
    config.settings.glossary = { showAlphabetNavigation: false };
    expect(render(loaded())).toMatchInlineSnapshot(
      `"<div class="ui container view-wrapper glossary-view"><article id="content"><header><h1 class="documentFirstHeading">Glossary</h1><p class="documentDescription">Terms</p></header><section id="content-core" class="glossary" tabindex="-1"><div class="glossary-status" role="status"></div><div class="glossary-letter"><h2 id="glossary-letter-A" tabindex="-1">A</h2><article class="term"><h3><a href="/glossary/apple">Apple</a><span class="variants"> <!-- -->apples</span></h3><div class="definition"><ol><li><p>A fruit, see <a href="/glossary/pear">pear</a></p></li><li><p>A company</p></li></ol></div></article></div><div class="glossary-letter"><h2 id="glossary-letter-Z" tabindex="-1">Z</h2><article class="term"><h3><a href="/glossary/zebra">Zebra</a></h3><div class="definition"><p>A striped animal</p></div></article></div><div class="glossary-letter"><h2 id="glossary-letter-Ä" tabindex="-1">Ä</h2><article class="term"><h3><a href="/glossary/äpfel">Äpfel</a></h3><div class="definition"><p>Plural of apple</p></div></article></div></section></article></div>"`,
    );
  });
});
