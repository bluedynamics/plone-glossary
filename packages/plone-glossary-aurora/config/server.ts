// The server's configuration of the Aurora adapter. Plone Aurora's registry
// applies it on the server only, after the add-ons' `index.ts`.
import type PloneClient from '@plone/client';
import type { ConfigType } from '@plone/registry';
import { sessionOf } from '../server/session.server';

declare module '@plone/types' {
  export interface RootLoaderData {
    /**
     * The session of the page's request, which decides whose terms the page
     * may show: the user id of the login, `null` without one.
     */
    glossarySession: string | null;
  }
}

/** What the marker reads of the arguments of a `rootLoaderData` utility. */
interface MarkerArgs {
  cli: Pick<PloneClient, 'config'>;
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

export default function applyServerConfig(config: ConfigType): ConfigType {
  config.registerUtility({
    name: 'glossarySession',
    type: 'rootLoaderData',
    method: glossarySession,
  });
  return config;
}
