// The server's configuration of the Aurora adapter. Plone Aurora's registry
// applies it on the server only, after the add-ons' `index.ts`.
import type PloneClient from '@plone/client';
import registry, { type ConfigType } from '@plone/registry';
import {
  loadGlossaryView,
  type GlossaryViewData,
} from '../server/glossaryView.server';
import { navrootOf } from '../server/navroot.server';
import { sessionOf } from '../server/session.server';

declare module '@plone/types' {
  export interface RootLoaderData {
    /**
     * The session of the page's request, which decides whose terms the page
     * may show: the user id of the login, `null` without one.
     */
    glossarySession: string | null;
    /**
     * The data of the glossary's list view, for a document request of a
     * glossary. `null` on any other page and on React Router's data requests,
     * where the view requests the route `@glossary-terms` itself.
     */
    glossaryView: GlossaryViewData | null;
  }
}

/** What the utilities read of the arguments of a `rootLoaderData` utility. */
interface MarkerArgs {
  cli: Pick<PloneClient, 'config'>;
  content: { '@type'?: string; '@id'?: unknown };
  request: Request;
}

/**
 * The session marker in the data of Aurora's root loader. It comes from the
 * token of the request's client, as the session of the terms route does:
 * Aurora's context of the user is set in neither. A failure gives `null`,
 * because a utility that throws breaks the page.
 */
async function glossarySession(args: MarkerArgs) {
  try {
    return {
      status: 200,
      data: { glossarySession: await sessionOf(args.cli.config.token) },
    };
  } catch {
    return { status: 200, data: { glossarySession: null } };
  }
}

/**
 * The data of a glossary's list view in the data of Aurora's root loader,
 * for a document request of a glossary only: React Router's data request of
 * a client-side navigation or a revalidation ends in `.data`, and the view
 * then requests the route `@glossary-terms` from the browser. A failure
 * gives `null`, because a utility that throws breaks the page.
 */
async function glossaryView(args: MarkerArgs) {
  try {
    const isGlossary = args.content['@type'] === 'Glossary';
    // The content's `@id`, which Aurora has turned into the app's path, is
    // what the view reads. `args.path` keeps a trailing slash of the URL.
    const id = args.content['@id'];
    const path =
      typeof id === 'string' && id.startsWith('/')
        ? navrootOf(id.slice(1))
        : null;
    const isDataRequest = new URL(args.request.url).pathname.endsWith('.data');
    return {
      status: 200,
      data: {
        glossaryView:
          isGlossary && !isDataRequest && path !== null
            ? await loadGlossaryView(args.cli, path, registry.settings.apiPath)
            : null,
      },
    };
  } catch {
    return { status: 200, data: { glossaryView: null } };
  }
}

export default function applyServerConfig(config: ConfigType): ConfigType {
  config.registerUtility({
    name: 'glossarySession',
    type: 'rootLoaderData',
    method: glossarySession,
  });
  config.registerUtility({
    name: 'glossaryView',
    type: 'rootLoaderData',
    method: glossaryView,
  });
  return config;
}
