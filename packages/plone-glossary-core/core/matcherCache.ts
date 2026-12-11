import { createMatcher } from './matcher';
import type { GlossaryTerm, Matcher } from './types';

/**
 * A definition with the backend's URLs turned into the frontend's. A
 * conversion that throws leaves the definition as it is: the matcher never
 * throws, and neither does what feeds it.
 */
function convert(
  definition: string,
  toAppHTML: (html: string) => string,
): string {
  try {
    return toAppHTML(definition);
  } catch {
    return definition;
  }
}

/**
 * Creates a cache of matchers: one matcher per term list, by identity, and
 * case option, built on first use. The frontend passes `toAppHTML`, which
 * turns backend URLs in a definition into its own, so a link or an image in
 * a popover stays inside the app. Malformed entries are passed on for the
 * matcher, which leaves them out.
 */
export function createMatcherCache(
  toAppHTML: (html: string) => string,
): (items: readonly GlossaryTerm[], caseSensitive: boolean) => Matcher {
  const caches = {
    sensitive: new WeakMap<readonly GlossaryTerm[], Matcher>(),
    insensitive: new WeakMap<readonly GlossaryTerm[], Matcher>(),
  };

  function withAppURLs(items: readonly GlossaryTerm[]): GlossaryTerm[] {
    return items.map((item) =>
      item && Array.isArray(item.definition)
        ? {
            ...item,
            definition: item.definition.map((definition) =>
              typeof definition === 'string'
                ? convert(definition, toAppHTML)
                : definition,
            ),
          }
        : item,
    );
  }

  return (items, caseSensitive) => {
    const cache = caseSensitive ? caches.sensitive : caches.insensitive;
    let matcher = cache.get(items);
    if (!matcher) {
      matcher = createMatcher(withAppURLs(items), { caseSensitive });
      cache.set(items, matcher);
    }
    return matcher;
  };
}
