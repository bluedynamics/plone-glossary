import { flattenHTMLToAppURL } from '@plone/volto/helpers/Url/Url';
import { createMatcherCache } from '@bluedynamics/plone-glossary-core/core';

/**
 * One matcher per term list and case option, built on first use. Backend
 * URLs in the definitions become app URLs, so a link or an image in a
 * popover stays inside the app.
 */
export const getMatcher = createMatcherCache(flattenHTMLToAppURL);
