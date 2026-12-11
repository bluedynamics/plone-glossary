import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkGuides, codeBlocks } from './check-guides.mjs';

const page = (...lines) => lines.join('\n');
const summary = (text) =>
  codeBlocks(text).map(({ lang, line, lines }) => ({ lang, line, lines }));

describe('codeBlocks', () => {
  it('reads a fence of three backticks with its language and first line', () => {
    assert.deepEqual(
      summary(page('# Title', '', '```ts', 'const a = 1;', '```', '')),
      [{ lang: 'ts', line: 4, lines: ['const a = 1;'] }],
    );
  });

  it('takes the first word of the info string as the language', () => {
    assert.equal(codeBlocks(page('```tsx title', 'x', '```'))[0].lang, 'tsx');
    assert.equal(codeBlocks(page('```', 'x', '```'))[0].lang, '');
  });

  it('reads a longer fence that shows a shorter one', () => {
    assert.deepEqual(
      summary(
        page('````md', '```ts', 'x', '```', '````', '```css', 'y', '```'),
      ),
      [
        { lang: 'md', line: 2, lines: ['```ts', 'x', '```'] },
        { lang: 'css', line: 7, lines: ['y'] },
      ],
    );
  });

  it('reads a fence of tildes, which only tildes close', () => {
    assert.deepEqual(summary(page('~~~ts', '```', 'x', '~~~')), [
      { lang: 'ts', line: 2, lines: ['```', 'x'] },
    ]);
  });

  it('closes a fence only with a line at least as long as its opening', () => {
    assert.deepEqual(summary(page('````ts', '```', '`````', 'after')), [
      { lang: 'ts', line: 2, lines: ['```'] },
    ]);
  });

  it('reads a fence indented inside a list item, without that indentation', () => {
    assert.deepEqual(
      summary(
        page(
          '1. Add the view:',
          '',
          '   ```tsx',
          '   export default View;',
          '     indented()',
          '   ```',
        ),
      ),
      [
        {
          lang: 'tsx',
          line: 4,
          lines: ['export default View;', '  indented()'],
        },
      ],
    );
  });

  it('reads the code blocks inside an admonition, not the admonition', () => {
    assert.deepEqual(
      summary(
        page(
          'Text.',
          '````{note}',
          'Inside the note:',
          '',
          '```ts',
          'x',
          '```',
          '````',
          '```css',
          'y',
          '```',
        ),
      ),
      [
        { lang: 'ts', line: 6, lines: ['x'] },
        { lang: 'css', line: 10, lines: ['y'] },
      ],
    );
  });

  it('reads the code blocks inside an admonition in a colon fence', () => {
    assert.deepEqual(
      summary(page(':::{tip}', '```shell', 'make lint', '```', ':::')),
      [{ lang: 'shell', line: 3, lines: ['make lint'] }],
    );
  });

  it('reads a code-block directive with its argument as the language, without its options', () => {
    assert.deepEqual(
      summary(
        page(
          '```{code-block} ts',
          ':linenos:',
          ':emphasize-lines: 1',
          'x',
          '```',
        ),
      ),
      [{ lang: 'ts', line: 4, lines: ['x'] }],
    );
  });

  it('takes a line of backticks that holds a backtick after the marker for text', () => {
    assert.deepEqual(summary(page('```not` a fence', '```ts', 'x', '```')), [
      { lang: 'ts', line: 3, lines: ['x'] },
    ]);
  });

  it('refuses a fence that does not close', () => {
    assert.throws(
      () => codeBlocks(page('Text.', '````ts', 'x', '```')),
      /^Error: line 2: the fence ```` does not close/,
    );
  });

  it('refuses a directive it does not know', () => {
    assert.throws(
      () => codeBlocks(page('```{mermaid}', 'graph LR', '```')),
      /^Error: line 1: the check does not know whether the directive \{mermaid\} holds code blocks/,
    );
  });

  it('refuses a colon fence without a directive', () => {
    assert.throws(
      () => codeBlocks(page(':::', 'x', ':::')),
      /^Error: line 1: a colon fence without a directive/,
    );
  });

  it('counts the lines of a nested block from the start of the page', () => {
    assert.throws(
      () =>
        codeBlocks(page('', '````{warning}', '```{mermaid}', '```', '````')),
      /^Error: line 3: /,
    );
  });
});

// Each case read by myst-parser 5.2.0 as well, see the report of Task 26.
describe('codeBlocks reads what MyST reads', () => {
  it('drops the blank line after the options of a directive', () => {
    assert.deepEqual(
      summary(page('```{code-block} ts', ':linenos:', '', 'x', '```')),
      [{ lang: 'ts', line: 4, lines: ['x'] }],
    );
  });

  it('drops a blank first line of a directive without options', () => {
    assert.deepEqual(summary(page('```{code-block} ts', '', 'x', '```')), [
      { lang: 'ts', line: 3, lines: ['x'] },
    ]);
  });

  it('drops the options of a directive given as a YAML block', () => {
    assert.deepEqual(
      summary(
        page('```{code-block} ts', '---', 'linenos: true', '---', 'x', '```'),
      ),
      [{ lang: 'ts', line: 5, lines: ['x'] }],
    );
  });

  it('refuses a YAML block of options that does not close', () => {
    assert.throws(
      () => codeBlocks(page('```{code-block} ts', '---', 'x', '```')),
      /^Error: line 2: the options block --- does not close/,
    );
  });

  it('drops the options of an admonition before it reads its code blocks', () => {
    assert.deepEqual(
      summary(
        page('````{note}', ':class: tip', '', '```ts', 'x', '```', '````'),
      ),
      [{ lang: 'ts', line: 5, lines: ['x'] }],
    );
  });

  it('refuses a fence inside a block quote', () => {
    assert.throws(
      () => codeBlocks(page('Text.', '', '> ```css', '> a {}', '> ```')),
      /^Error: line 3: a fence inside a block quote/,
    );
    assert.throws(
      () => codeBlocks(page('> 1. Step', '>', '>    ```css', '>    a {}')),
      /^Error: line 3: a fence inside a block quote/,
    );
  });

  it('refuses a fence indented four spaces or more beyond its context', () => {
    // MyST reads these lines as indented code or, after a paragraph, as text.
    assert.throws(
      () => codeBlocks(page('Text.', '', '    ```ts', '    x', '    ```')),
      /^Error: line 3: a fence indented 4 spaces in its context/,
    );
    assert.throws(
      () => codeBlocks(page('Text', '    ```ts', '    x', '    ```')),
      /^Error: line 2: a fence indented 4 spaces in its context/,
    );
    assert.throws(
      () =>
        codeBlocks(page('- item', '', '      ```ts', '      x', '      ```')),
      /^Error: line 3: a fence indented 4 spaces in its context/,
    );
  });

  it('refuses indented code without a fence', () => {
    assert.throws(
      () => codeBlocks(page('Text.', '', '    const a = 1;')),
      /^Error: line 3: indented code without a fence/,
    );
  });

  it('reads text indented after a paragraph line as text', () => {
    assert.deepEqual(
      summary(page('Text', '    more text', '```ts', 'x', '```')),
      [{ lang: 'ts', line: 4, lines: ['x'] }],
    );
  });

  it('closes a fence only with a line indented less than four spaces', () => {
    assert.deepEqual(
      summary(page('```ts', 'x', '    ```', 'y', '   ```', 'after')),
      [{ lang: 'ts', line: 2, lines: ['x', '    ```', 'y'] }],
    );
  });

  it('reads a fence in a nested list and after a lazy line of a list item', () => {
    assert.deepEqual(
      summary(page('- a', '  - b', '', '    ```ts', '    x', '    ```')),
      [{ lang: 'ts', line: 5, lines: ['x'] }],
    );
    assert.deepEqual(
      summary(
        page('- item text', 'continued lazily', '  ```ts', '  x', '  ```'),
      ),
      [{ lang: 'ts', line: 4, lines: ['x'] }],
    );
    assert.deepEqual(
      summary(page('1.  Wide', '', '    ```ts', '    x', '    ```')),
      [{ lang: 'ts', line: 4, lines: ['x'] }],
    );
  });

  it('reads a fence after a list as a fence of the page', () => {
    assert.deepEqual(summary(page('- item', '', '```ts', 'x', '```')), [
      { lang: 'ts', line: 4, lines: ['x'] },
    ]);
  });

  it('refuses a fence in a list item that ends with the item', () => {
    assert.throws(
      () => codeBlocks(page('- item', '', '  ```ts', '  x', 'y', '  ```')),
      /^Error: line 5: the fence of line 3 ends with its list item here/,
    );
  });

  it('refuses a fence on the line of a list marker', () => {
    assert.throws(
      () => codeBlocks(page('- ```ts', '  x', '  ```')),
      /^Error: line 1: a fence on the line of a list marker/,
    );
  });

  it('refuses a directive whose name holds a colon', () => {
    assert.throws(
      () => codeBlocks(page('```{py:function} f()', 'x', '```')),
      /^Error: line 1: the check does not know whether the directive \{py:function\} holds code blocks/,
    );
  });
});

describe('checkGuides', () => {
  const GUIDES = 'docs/docs/how-to-guides';
  const DEMO = 'volto/demo/src';
  const files = {
    [`${GUIDES}/one.md`]: page('# One', '', '```ts', 'const a = 1;', '```', ''),
    [`${GUIDES}/two.md`]: page('# Two', '', '```ts', 'other', '```', ''),
    [`${DEMO}/a.ts`]: 'const a = 1;\n',
  };
  const read = (path) => files[path] ?? null;
  const check = (fields = {}) => ({
    guide: 'one.md',
    block: 0,
    lang: 'ts',
    file: 'a.ts',
    mode: 'equal',
    ...fields,
  });

  it('runs every check and counts it', () => {
    assert.deepEqual(
      checkGuides({ blockCounts: { 'one.md': 1 }, checks: [check()], read }),
      { problems: [], ran: 1 },
    );
  });

  it('reports a check whose guide has no number of code blocks', () => {
    const { problems } = checkGuides({
      blockCounts: { 'one.md': 1 },
      checks: [check(), check({ guide: 'two.md' })],
      read,
    });
    assert.equal(problems.length, 2);
    assert.match(
      problems[0],
      /^docs\/docs\/how-to-guides\/two.md: blockCounts gives no number of code blocks for this guide/,
    );
    // The check runs all the same, and its block differs from the file.
    assert.match(problems[1], /two.md, code block 1 .* line 1 differs/);
  });

  it('reports a guide that does not exist, once, and does not count its check', () => {
    assert.deepEqual(
      checkGuides({
        blockCounts: { 'gone.md': 1 },
        checks: [check({ guide: 'gone.md' }), check({ guide: 'gone.md' })],
        read,
      }),
      {
        problems: ['docs/docs/how-to-guides/gone.md does not exist.'],
        ran: 0,
      },
    );
  });

  it('reports a block the guide does not have, a missing demo file, and a mode it does not know', () => {
    const { problems } = checkGuides({
      blockCounts: { 'one.md': 1 },
      checks: [
        check({ block: 1 }),
        check({ file: 'gone.ts' }),
        check({ mode: 'similar' }),
      ],
      read,
    });
    assert.deepEqual(
      problems.map((problem) => problem.replace(/^.*?: /, '')),
      [
        'the guide has no such code block',
        'the file does not exist',
        'the check has an unknown mode "similar"',
      ],
    );
  });

  it('reads a file of the repository that a check gives as its path', () => {
    const repositoryFiles = {
      ...files,
      'volto/volto.config.js': 'const addons = [\n  "a",\n  "b",\n];\n',
      [`${GUIDES}/three.md`]: page(
        '```js',
        'const addons = [',
        '  "a",',
        '];',
        '```',
      ),
    };
    const readRepository = (path) => repositoryFiles[path] ?? null;
    assert.deepEqual(
      checkGuides({
        blockCounts: { 'three.md': 1 },
        checks: [
          check({
            guide: 'three.md',
            lang: 'js',
            file: undefined,
            path: 'volto/volto.config.js',
            mode: 'excerpt',
          }),
        ],
        read: readRepository,
      }),
      { problems: [], ran: 1 },
    );
    const { problems } = checkGuides({
      blockCounts: { 'one.md': 1 },
      checks: [check({ file: undefined, path: 'gone.js' })],
      read,
    });
    assert.deepEqual(problems, [
      'docs/docs/how-to-guides/one.md, code block 1 (starts at line 4) does not show gone.js: the file does not exist',
    ]);
  });

  it('accepts a guide without code blocks, and reports a block added to it', () => {
    const empty = { [`${GUIDES}/four.md`]: page('# Four', '', 'Text.', '') };
    const readEmpty = (path) => empty[path] ?? null;
    assert.deepEqual(
      checkGuides({
        blockCounts: { 'four.md': 0 },
        checks: [],
        read: readEmpty,
      }),
      { problems: [], ran: 0 },
    );
    const { problems } = checkGuides({
      blockCounts: { 'one.md': 0 },
      checks: [],
      read,
    });
    assert.match(problems[0], /one.md has 1 code blocks, the check expects 0/);
  });

  it('reports a guide whose code blocks it cannot read', () => {
    const { problems } = checkGuides({
      blockCounts: { 'one.md': 1 },
      checks: [check()],
      read: (path) =>
        path.endsWith('one.md') ? page('> ```ts', '> x', '> ```') : read(path),
    });
    assert.deepEqual(problems, [
      'docs/docs/how-to-guides/one.md, line 1: a fence inside a block quote; the check does not read block quotes.',
    ]);
  });
});

describe('the command line', () => {
  const script = fileURLToPath(new URL('./check-guides.mjs', import.meta.url));
  const repository = fileURLToPath(new URL('..', import.meta.url));

  it('passes the guides of the repository', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^The guides show the demo's code: 14 checks /);
  });

  it('runs when it is started through a symlinked path', (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'check-guides-'));
    const link = join(folder, 'repository');
    symlinkSync(repository, link, 'dir');
    // The link only, never what it points to.
    t.after(() => {
      unlinkSync(link);
      rmdirSync(folder);
    });
    const linked = join(link, 'scripts', 'check-guides.mjs');
    assert.equal(readFileSync(linked, 'utf8'), readFileSync(script, 'utf8'));
    const result = spawnSync(process.execPath, [linked], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^The guides show the demo's code: /);
  });
});
