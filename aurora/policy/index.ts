import type { ConfigType } from '@plone/registry';

// The default add-on of the development app, which holds the app's own
// settings, as Plone Aurora's documentation describes an app's entry-point
// configuration. The app registers it last, so that its settings win.
export default function applyConfig(config: ConfigType): ConfigType {
  // Aurora supports only English unless the app says otherwise. With German,
  // Aurora detects the interface language of a request from the search
  // parameter `lng`, the cookie `aurora_language`, or `Accept-Language`, and
  // the acceptance specs see the glossary view's German strings.
  config.settings.supportedLanguages = ['en', 'de'];
  return config;
}
