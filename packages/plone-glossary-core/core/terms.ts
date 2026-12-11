import type { GlossaryTerm } from './types';

/**
 * An entry of `@glossary_terms` as the package keeps it: without its
 * `definition`, the stored input, and with the definitions that the backend
 * filtered. The package inserts only filtered HTML into the page.
 */
export interface GlossaryEntry {
  '@id': string;
  id: string;
  title: string;
  terms: string[];
  description: string;
  /**
   * The definitions of `@tooltip_terms` of the glossary under the entry's
   * exact title, without empty ones and without repeats.
   */
  definitions: string[];
}

/** An entry as the glossary view lists it, read from what the answer held. */
export interface GlossaryListEntry {
  id: string | null;
  title: string;
  variants: string[];
  definitions: string[];
}

/** A letter of the glossary view with its entries. */
export interface GlossarySection {
  letter: string;
  entries: GlossaryListEntry[];
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function itemsOf(result: unknown): unknown {
  return result && typeof result === 'object'
    ? (result as { items?: unknown }).items
    : undefined;
}

/**
 * The definitions of an answer of `@tooltip_terms` by term, without empty
 * ones and without repeats. Items and values of another shape are left out.
 */
export function definitionsByTerm(result: unknown): Map<string, string[]> {
  const byTerm = new Map<string, string[]>();
  const items = itemsOf(result);
  for (const item of Array.isArray(items) ? items : []) {
    const { term, definition } = (item ?? {}) as {
      term?: unknown;
      definition?: unknown;
    };
    if (typeof term !== 'string' || !Array.isArray(definition)) continue;
    const known = byTerm.get(term) ?? [];
    for (const value of definition) {
      if (typeof value === 'string' && value && !known.includes(value)) {
        known.push(value);
      }
    }
    byTerm.set(term, known);
  }
  return byTerm;
}

/**
 * The groups of `@glossary_terms`, each entry with the definitions of
 * `@tooltip_terms` of the same glossary under its exact title, and without
 * its own `definition`, which the backend did not filter and which the
 * result never keeps. Groups and entries of another shape stay as they are,
 * the view leaves them out.
 */
export function joinDefinitions(
  groups: Record<string, unknown>,
  byTerm: Map<string, string[]>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(groups).map(([letter, entries]) => [
      letter,
      Array.isArray(entries)
        ? entries.map((entry: unknown) => {
            if (!entry || typeof entry !== 'object') return entry;
            const joined: Record<string, unknown> = { ...entry };
            delete joined['definition'];
            // Every key is a string: a title of another type finds nothing.
            joined['definitions'] = byTerm.get(joined['title'] as string) ?? [];
            return joined;
          })
        : entries,
    ]),
  );
}

/** The items of an answer of `@tooltip_terms`, `[]` when they are no list. */
export function tooltipItemsOf(result: unknown): GlossaryTerm[] {
  const items = itemsOf(result);
  return Array.isArray(items) ? (items as GlossaryTerm[]) : [];
}

/**
 * The groups of an answer of `@glossary_terms` joined with the definitions
 * of an answer of `@tooltip_terms`, `{}` when the groups are no plain object.
 */
export function glossaryGroupsOf(
  terms: unknown,
  definitions: unknown,
): Record<string, GlossaryEntry[]> {
  const items = itemsOf(terms);
  const usable = items && typeof items === 'object' && !Array.isArray(items);
  return usable
    ? (joinDefinitions(
        items as Record<string, unknown>,
        definitionsByTerm(definitions),
      ) as Record<string, GlossaryEntry[]>)
    : {};
}

/** The strings of a value that should be a list of strings. */
function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** An entry that can be shown: an object with a title. */
function isEntry(entry: unknown): entry is Record<string, unknown> {
  return (
    !!entry &&
    typeof entry === 'object' &&
    typeof (entry as { title?: unknown }).title === 'string'
  );
}

/**
 * The letters of the glossary view and its sections. The letters are A to Z
 * followed by every other group with at least one entry that can be shown,
 * in the groups' order. The sections are the letters with such entries, in
 * the order of the letters. An entry can be shown when it is an object with a
 * string title; the rest of its fields is read as far as it has the right
 * type, because the groups may come from other code or another version.
 */
export function sectionsOf(groups: Record<string, unknown>): {
  letters: string[];
  sections: GlossarySection[];
} {
  const usable: Record<string, GlossaryListEntry[]> = {};
  for (const [letter, entries] of Object.entries(groups)) {
    const shown = (Array.isArray(entries) ? entries : [])
      .filter(isEntry)
      .map((entry) => ({
        id: typeof entry['@id'] === 'string' ? entry['@id'] : null,
        title: entry['title'] as string,
        variants: stringsOf(entry['terms']),
        definitions: stringsOf(entry['definitions']),
      }));
    if (shown.length > 0) usable[letter] = shown;
  }
  const letters = [
    ...ALPHABET,
    ...Object.keys(usable).filter((group) => !ALPHABET.includes(group)),
  ];
  return {
    letters,
    sections: letters.flatMap((letter) => {
      const entries = usable[letter];
      return entries ? [{ letter, entries }] : [];
    }),
  };
}
