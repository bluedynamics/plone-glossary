import type { ConfigType } from '@plone/registry';
import DemoCard from './DemoCard';
import QuoteView from './QuoteView';

declare global {
  interface Window {
    __PLONE_GLOSSARY_SETTINGS__?: unknown;
  }
}

function applyConfig(config: ConfigType) {
  // Without an edit component, Volto's editor shows the view of a block and
  // the fields of its blockSchema in the sidebar.
  config.blocks.blocksConfig.quote = {
    id: 'quote',
    title: 'Quote',
    icon: config.blocks.blocksConfig.title.icon,
    group: 'text',
    view: QuoteView,
    blockSchema: {
      title: 'Quote',
      fieldsets: [
        { id: 'default', title: 'Default', fields: ['quote', 'source'] },
      ],
      properties: {
        quote: { title: 'Quote', widget: 'textarea' },
        source: { title: 'Source' },
      },
      required: [],
    },
    restricted: false,
    mostUsed: false,
    sidebarTab: 1,
  };

  config.blocks.blocksConfig.demoCard = {
    id: 'demoCard',
    title: 'Demo card',
    icon: config.blocks.blocksConfig.title.icon,
    group: 'common',
    view: DemoCard,
    blockSchema: {
      title: 'Demo card',
      fieldsets: [
        {
          id: 'default',
          title: 'Default',
          fields: ['title', 'description', 'href'],
        },
      ],
      properties: {
        title: { title: 'Title' },
        description: { title: 'Description', widget: 'textarea' },
        href: { title: 'Link', widget: 'url' },
      },
      required: [],
    },
    restricted: false,
    mostUsed: false,
    sidebarTab: 1,
  };

  // Test hook: the object the package reads at render time.
  if (typeof window !== 'undefined') {
    window.__PLONE_GLOSSARY_SETTINGS__ = config.settings.glossary;
  }
  return config;
}

export default applyConfig;
