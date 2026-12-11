import type { ConfigType } from '@plone/registry';
import DemoCard from './DemoCard';
import QuoteView from './QuoteView';
import markedTrigger from './trigger';

// Named configurations of the guides "Replace or wrap the trigger" and
// "Choose where tooltips appear". The development setup does not apply
// them; list one in volto.config.js, such as
// 'plone-glossary-demo:markedTrigger', to try it.
export { markedTrigger };
export { default as tooltipArea } from './tooltipArea';

declare global {
  interface Window {
    __PLONE_GLOSSARY_SETTINGS__?: unknown;
    __PLONE_GLOSSARY_DEMO__?: { markedTrigger: () => void };
  }
}

export default function applyConfig(config: ConfigType) {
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

  // Test hooks: the object the package reads at render time, and the
  // registration of the wrapped trigger, which a test applies in the page.
  if (typeof window !== 'undefined') {
    window.__PLONE_GLOSSARY_SETTINGS__ = config.settings.glossary;
    window.__PLONE_GLOSSARY_DEMO__ = {
      markedTrigger: () => {
        markedTrigger(config);
      },
    };
  }
  return config;
}
