import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { codeBlocks } from './check-guides.mjs';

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

describe('the command line', () => {
  const script = fileURLToPath(new URL('./check-guides.mjs', import.meta.url));

  it('passes the guides of the repository', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^The guides show the demo's code: /);
  });
});
