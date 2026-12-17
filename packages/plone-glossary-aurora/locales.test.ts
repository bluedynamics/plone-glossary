import fs from 'node:fs';
import path from 'node:path';
import type { GlossaryViewStrings } from '@bluedynamics/plone-glossary-core/react';

type Locale = { 'plone-glossary': Record<string, string> };

const localesDir = path.join(__dirname, 'locales');
const read = (language: string): Locale =>
  JSON.parse(
    fs.readFileSync(path.join(localesDir, language, 'common.json'), 'utf8'),
  );

// The keys of GlossaryViewStrings: a key that the type gains or loses stops
// the type check here.
const english = read('en')['plone-glossary'] as Record<
  keyof GlossaryViewStrings,
  string
>;
const expectedKeys = Object.keys({
  alphabetNavigation: english.alphabetNavigation,
  noTerms: english.noTerms,
  termsLoaded: english.termsLoaded,
  termsLoading: english.termsLoading,
  termsNotLoaded: english.termsNotLoaded,
  tryAgain: english.tryAgain,
} satisfies Record<keyof GlossaryViewStrings, string>).sort();

describe('the glossary view translations', () => {
  const languages = fs.readdirSync(localesDir);

  it('has English and German', () => {
    expect(languages).toEqual(expect.arrayContaining(['de', 'en']));
  });

  for (const language of languages) {
    it(`holds exactly the strings of the view in ${language}`, () => {
      const file = read(language);
      expect(Object.keys(file)).toEqual(['plone-glossary']);
      const strings = file['plone-glossary'];
      expect(Object.keys(strings).sort()).toEqual(expectedKeys);
      for (const value of Object.values(strings)) {
        expect(value.trim()).not.toBe('');
      }
    });
  }
});
