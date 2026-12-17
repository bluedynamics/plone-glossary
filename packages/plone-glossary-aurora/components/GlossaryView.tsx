// The glossary view of Plone Aurora, the view of the content type Glossary.
// Aurora renders it without props in place of the whole content area, so it
// renders the title and the description itself, then the core's list view.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Link,
  NavigationType,
  useLocation,
  useNavigationType,
  useRouteLoaderData,
} from 'react-router';
import config from '@plone/registry';
import type { RootLoaderData } from '@plone/types';
import {
  GlossaryListView,
  type GlossaryViewStrings,
} from '@bluedynamics/plone-glossary-core/react';
import { getGlossarySettings } from '../settings';
import { useGlossaryView } from './useGlossaryView';

/** React Router's navigation types, by their values, as the core names them. */
const NAVIGATION_TYPES = {
  [NavigationType.Push]: 'PUSH',
  [NavigationType.Pop]: 'POP',
  [NavigationType.Replace]: 'REPLACE',
} as const;

/** The server has turned the backend's addresses into the app's already. */
const asIs = (value: string) => value;

/**
 * The glossary page: the title and the description of the glossary, then
 * the list with its letter navigation, focus, and retry, which comes from
 * the core. The strings come from the adapter's translations, under
 * `plone-glossary` in the namespace `common`.
 */
export default function GlossaryView(): ReactNode {
  const root = useRouteLoaderData<RootLoaderData>('root');
  const content = root?.content;
  const view = useGlossaryView();
  const { t } = useTranslation();
  const { hash } = useLocation();
  const navigationType = NAVIGATION_TYPES[useNavigationType()];
  const { showAlphabetNavigation } = getGlossarySettings();
  const strings: GlossaryViewStrings = {
    alphabetNavigation: t('plone-glossary.alphabetNavigation'),
    termsLoading: t('plone-glossary.termsLoading'),
    termsNotLoaded: t('plone-glossary.termsNotLoaded'),
    termsLoaded: t('plone-glossary.termsLoaded'),
    noTerms: t('plone-glossary.noTerms'),
    tryAgain: t('plone-glossary.tryAgain'),
  };

  const page = (
    <>
      <header>
        {/* The classes of Aurora's title of a view without blocks. */}
        <h1 className="documentFirstHeading slate-title">{content?.title}</h1>
        {Boolean(content?.description) && (
          <p className="documentDescription">{content?.description}</p>
        )}
      </header>
      {/* Aurora keeps the view mounted from one glossary to the next. The
          key gives each glossary a list view of its own, as Volto gives each
          content its view, so that a retry on the glossary the reader left
          neither shows as loading nor moves the focus or speaks on the next
          one. The state of the request, above the key, follows the glossary
          itself. */}
      <GlossaryListView
        key={content?.['@id']}
        {...view}
        showAlphabetNavigation={showAlphabetNavigation}
        strings={strings}
        hash={hash}
        navigationType={navigationType}
        Link={Link}
        toAppURL={asIs}
        toAppHTML={asIs}
      />
    </>
  );
  // Aurora's own views render their content in its registered container.
  const Container = config.getComponent('Container').component;
  return Container ? <Container width="default">{page}</Container> : page;
}
