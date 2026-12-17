// Generates the Aurora adapter's translations from the Volto adapter's po
// files, which stay the one source. Aurora's registry reads
// `locales/<lang>/common.json` of an add-on, one top-level key per package.
//
//   node scripts/aurora-locales.mjs           write the files
//   node scripts/aurora-locales.mjs --check   exit 1 and name each file that differs
//
// `--root <folder>` reads and writes below another repository root, which
// the tests use.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VOLTO = 'packages/plone-glossary';
const AURORA = 'packages/plone-glossary-aurora';
const NAMESPACE = 'plone-glossary';

// The keys of GlossaryViewStrings, sorted.
export const KEYS = [
  'alphabetNavigation',
  'noTerms',
  'termsLoaded',
  'termsLoading',
  'termsNotLoaded',
  'tryAgain',
];

const unescape = (text) =>
  text.replace(/\\(["\\n])/g, (_, character) =>
    character === 'n' ? '\n' : character,
  );

// The strings of one line: the content of its first double-quoted string.
const quoted = (line) => {
  const match = /"((?:[^"\\]|\\.)*)"\s*$/.exec(line);
  return match ? unescape(match[1]) : '';
};

// Reads the entries of a po or pot file as msgid to msgstr, continuation
// lines joined. Comments are ignored.
export const parsePo = (text) => {
  const entries = new Map();
  let field = null;
  let id = '';
  let str = '';
  const flush = () => {
    if (id !== '') entries.set(id, str);
    id = '';
    str = '';
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('msgid ')) {
      flush();
      field = 'id';
      id = quoted(line);
    } else if (line.startsWith('msgstr ')) {
      field = 'str';
      str = quoted(line);
    } else if (line.startsWith('"')) {
      if (field === 'id') id += quoted(line);
      else if (field === 'str') str += quoted(line);
    } else if (line.trim() === '') {
      flush();
      field = null;
    }
  }
  flush();
  return entries;
};

// Reads the pot file as msgid to the English default of its `#. Default:`
// comment.
export const parsePot = (text) => {
  const defaults = new Map();
  let fallback = null;
  let id = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('#. Default: ')) {
      fallback = quoted(line);
    } else if (line.startsWith('msgid ')) {
      id = quoted(line);
      if (id !== '' && fallback !== null) defaults.set(id, fallback);
      fallback = null;
    }
  }
  return defaults;
};

// The id of each key in messages.ts.
const readIds = (messages) => {
  const ids = {};
  for (const key of KEYS) {
    const match = new RegExp(
      `\\b${key}:\\s*\\{\\s*id:\\s*'((?:[^'\\\\]|\\\\.)*)'`,
    ).exec(messages);
    if (!match)
      throw new Error(`messages.ts has no message with the key ${key}`);
    ids[key] = unescape(match[1]);
  }
  return ids;
};

// The languages: the folders of the Volto adapter's locales that hold a po
// file.
const languagesOf = (root) =>
  readdirSync(join(root, VOLTO, 'locales'), { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(
          join(root, VOLTO, 'locales', entry.name, 'LC_MESSAGES', 'volto.po'),
        ),
    )
    .map((entry) => entry.name)
    .sort();

// The content of each language's common.json, as data.
export const buildLocales = (root) => {
  const ids = readIds(
    readFileSync(join(root, VOLTO, 'src', 'volto', 'messages.ts'), 'utf8'),
  );
  const defaults = parsePot(
    readFileSync(join(root, VOLTO, 'locales', 'volto.pot'), 'utf8'),
  );
  const locales = {};
  for (const language of languagesOf(root)) {
    const po = parsePo(
      readFileSync(
        join(root, VOLTO, 'locales', language, 'LC_MESSAGES', 'volto.po'),
        'utf8',
      ),
    );
    const strings = {};
    for (const key of KEYS) {
      const id = ids[key];
      let text = po.get(id) ?? '';
      if (text === '' && language === 'en') text = defaults.get(id) ?? '';
      if (text === '') {
        throw new Error(
          `The key ${key} has no text in the language ${language} (message "${id}")`,
        );
      }
      strings[key] = text;
    }
    locales[language] = { [NAMESPACE]: strings };
  }
  return locales;
};

const fileOf = (root, language) =>
  join(root, AURORA, 'locales', language, 'common.json');
const serialize = (value) => JSON.stringify(value, null, 2) + '\n';

export const main = (argv) => {
  const rootAt = argv.indexOf('--root');
  const root =
    rootAt === -1
      ? resolve(dirname(fileURLToPath(import.meta.url)), '..')
      : resolve(argv[rootAt + 1]);
  const check = argv.includes('--check');
  const locales = buildLocales(root);
  const differing = [];
  for (const [language, value] of Object.entries(locales)) {
    const file = fileOf(root, language);
    const content = serialize(value);
    if (existsSync(file) && readFileSync(file, 'utf8') === content) continue;
    if (check) {
      differing.push(relative(root, file));
    } else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
      console.log(`Wrote ${relative(root, file)}`);
    }
  }
  if (differing.length > 0) {
    for (const file of differing) {
      console.error(
        `${file} differs from the po files, run make i18n in aurora/`,
      );
    }
    return 1;
  }
  return 0;
};

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
