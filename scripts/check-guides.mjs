#!/usr/bin/env node
// Check that the how-to guides show the demo add-on's code byte for byte.
// The guides "Add tooltips to a block" and "Show tooltips in cards" present
// files of packages/demo/src. Each entry below names a code block of a guide
// (counted from 0 in the order of the page) and the demo file it shows:
// "equal" means the block is the whole file, "part" means the block's lines
// (or the lines from `from` to `to`) appear in the file in that order.
// Usage: node scripts/check-guides.mjs
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guides = 'docs/docs/how-to-guides';
const demo = 'packages/demo/src';

const checks = [
  {
    guide: 'add-tooltips-to-a-block.md',
    block: 0,
    lang: 'ts',
    file: 'QuoteView.tsx',
    mode: 'part',
  },
  {
    guide: 'add-tooltips-to-a-block.md',
    block: 1,
    lang: 'tsx',
    file: 'QuoteView.tsx',
    mode: 'equal',
  },
  {
    guide: 'add-tooltips-to-a-block.md',
    block: 2,
    lang: 'ts',
    file: 'index.ts',
    mode: 'part',
    from: /^ {2}\/\/ Without an edit component/,
    to: /^ {2}\};$/,
  },
  {
    guide: 'tooltips-in-cards.md',
    block: 0,
    lang: 'tsx',
    file: 'DemoCard.tsx',
    mode: 'equal',
  },
  {
    guide: 'tooltips-in-cards.md',
    block: 1,
    lang: 'ts',
    file: 'volto-types.d.ts',
    mode: 'equal',
  },
  {
    guide: 'tooltips-in-cards.md',
    block: 2,
    lang: 'css',
    file: 'demo.css',
    mode: 'part',
  },
  {
    guide: 'tooltips-in-cards.md',
    block: 3,
    lang: 'css',
    file: 'demo.css',
    mode: 'part',
  },
];

/** The fenced code blocks of a Markdown file, with their language and first line. */
function codeBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const open = /^```(\w+)\s*$/.exec(lines[i]);
    if (!open) continue;
    const start = i + 1;
    let end = start;
    while (end < lines.length && lines[end] !== '```') end += 1;
    blocks.push({
      lang: open[1],
      line: start + 1,
      lines: lines.slice(start, end),
    });
    i = end;
  }
  return blocks;
}

/** The lines of a file without the empty string after its final newline. */
function fileLines(path) {
  const lines = readFileSync(path, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function select(lines, from, to) {
  if (!from) return lines;
  const start = lines.findIndex((line) => from.test(line));
  const end = lines.findIndex((line, index) => index > start && to.test(line));
  return start === -1 || end === -1 ? [] : lines.slice(start, end + 1);
}

/** The first difference as text, or null when `wanted` matches. */
function difference(wanted, file, mode) {
  if (mode === 'equal') {
    const length = Math.max(wanted.length, file.length);
    for (let i = 0; i < length; i += 1) {
      if (wanted[i] !== file[i]) {
        return `line ${i + 1} differs:\n  guide: ${JSON.stringify(wanted[i] ?? '(end of block)')}\n  file:  ${JSON.stringify(file[i] ?? '(end of file)')}`;
      }
    }
    return null;
  }
  if (wanted.length === 0)
    return 'the lines to compare were not found in the block';
  const starts = file.flatMap((line, index) =>
    line === wanted[0] ? [index] : [],
  );
  if (starts.length === 0) {
    return `the block's first line is not in the file: ${JSON.stringify(wanted[0])}`;
  }
  let best = { matched: -1, index: 0 };
  for (const start of starts) {
    let matched = 0;
    while (matched < wanted.length && file[start + matched] === wanted[matched])
      matched += 1;
    if (matched === wanted.length) return null;
    if (matched > best.matched) best = { matched, index: start };
  }
  const i = best.matched;
  return `line ${i + 1} of the compared lines differs (file line ${best.index + i + 1}):\n  guide: ${JSON.stringify(wanted[i])}\n  file:  ${JSON.stringify(file[best.index + i] ?? '(end of file)')}`;
}

let failures = 0;
for (const check of checks) {
  const guidePath = resolve(root, guides, check.guide);
  const filePath = resolve(root, demo, check.file);
  const block = codeBlocks(readFileSync(guidePath, 'utf8'))[check.block];
  const where = `${relative(root, guidePath)}, code block ${check.block + 1}`;
  let problem;
  if (!block) {
    problem = 'the guide has no such code block';
  } else if (block.lang !== check.lang) {
    problem = `the block is "${block.lang}", expected "${check.lang}"; did the guide's blocks move?`;
  } else {
    problem = difference(
      select(block.lines, check.from, check.to),
      fileLines(filePath),
      check.mode,
    );
  }
  if (problem) {
    failures += 1;
    const at = block ? ` (starts at line ${block.line})` : '';
    console.error(
      `${where}${at} does not show ${relative(root, filePath)}: ${problem}`,
    );
  }
}

if (failures) {
  console.error(
    `\n${failures} code block(s) of the guides differ from the demo add-on.`,
  );
  console.error(
    'Change the guide and the demo file together, so the guide shows tested code.',
  );
  process.exit(1);
}
console.log(
  `The guides show the demo's code: ${checks.length} code blocks checked.`,
);
