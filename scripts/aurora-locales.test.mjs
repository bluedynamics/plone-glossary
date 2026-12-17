import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildLocales, parsePo, parsePot } from './aurora-locales.mjs';

const repository = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(repository, 'scripts', 'aurora-locales.mjs');
const volto = 'packages/plone-glossary';
const aurora = 'packages/plone-glossary-aurora';

const temporary = [];
// A copy of the files that the script reads and writes, in a folder of its
// own.
const copy = () => {
  const root = mkdtempSync(join(tmpdir(), 'aurora-locales-'));
  temporary.push(root);
  for (const path of [
    `${volto}/src/volto/messages.ts`,
    `${volto}/locales`,
    `${aurora}/locales`,
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(repository, path), join(root, path), { recursive: true });
  }
  return root;
};
const run = (root, ...args) =>
  spawnSync('node', [script, '--root', root, ...args], { encoding: 'utf8' });

after(() => {
  for (const root of temporary) rmSync(root, { recursive: true, force: true });
});

describe('parsePo', () => {
  it('joins continuation lines and unescapes quotes, backslashes, and newlines', () => {
    const text = [
      'msgid "A"',
      'msgstr ""',
      '"He said \\"hi\\" "',
      '"and left\\\\\\n"',
      '"now"',
      '',
    ].join('\n');
    assert.deepEqual(
      parsePo(text),
      new Map([['A', 'He said "hi" and left\\\nnow']]),
    );
  });

  it('joins a msgid that spans lines', () => {
    const text = 'msgid ""\n"Long "\n"id"\nmsgstr "Text"\n';
    assert.equal(parsePo(text).get('Long id'), 'Text');
  });
});

describe('parsePot', () => {
  it('reads the default of an entry from its comment', () => {
    const text =
      '#. Default: "Try again"\n#: volto/messages\nmsgid "Try again"\nmsgstr ""\n';
    assert.equal(parsePot(text).get('Try again'), 'Try again');
  });
});

describe('buildLocales', () => {
  it('reads the repository, German and English', () => {
    const locales = buildLocales(repository);
    assert.equal(
      locales.de['plone-glossary'].alphabetNavigation,
      'Glossar-Register',
    );
    assert.equal(locales.en['plone-glossary'].tryAgain, 'Try again');
    assert.deepEqual(Object.keys(locales.de['plone-glossary']), [
      'alphabetNavigation',
      'noTerms',
      'termsLoaded',
      'termsLoading',
      'termsNotLoaded',
      'tryAgain',
    ]);
  });

  it('fails with the key when messages.ts lacks it', () => {
    const root = copy();
    const file = join(root, `${volto}/src/volto/messages.ts`);
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('tryAgain: {', 'tryOnceMore: {'),
    );
    assert.throws(() => buildLocales(root), /tryAgain/);
  });

  it('fails with the key and the language when a translation is empty', () => {
    const root = copy();
    const file = join(root, `${volto}/locales/de/LC_MESSAGES/volto.po`);
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'msgstr "Erneut versuchen"',
        'msgstr ""',
      ),
    );
    assert.throws(() => buildLocales(root), /tryAgain.*de|de.*tryAgain/);
  });
});

describe('the command', () => {
  it('passes --check against the generated files', () => {
    const result = run(copy(), '--check');
    assert.equal(result.status, 0, result.stderr);
  });

  it('passes --check on the repository', () => {
    const result = spawnSync('node', [script, '--check'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  });

  it('fails --check on a changed file, names it, and writes nothing', () => {
    const root = copy();
    const file = join(root, `${aurora}/locales/de/common.json`);
    writeFileSync(file, '{}\n');
    const result = run(root, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /de\/common\.json/);
    assert.equal(readFileSync(file, 'utf8'), '{}\n');
  });

  it('writes the files without --check', () => {
    const root = copy();
    const file = join(root, `${aurora}/locales/de/common.json`);
    writeFileSync(file, '{}\n');
    assert.equal(run(root).status, 0);
    assert.equal(
      readFileSync(file, 'utf8'),
      readFileSync(join(repository, aurora, 'locales/de/common.json'), 'utf8'),
    );
  });
});
