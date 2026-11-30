#!/usr/bin/env node
// Check that the how-to guides show the demo add-on's code.
// The guides "Add tooltips to a block" and "Show tooltips in cards" present
// files of packages/demo/src. Each entry below names a code block of a guide
// (counted from 0 in the order of the page) and the demo file it shows:
// - "equal": the block is the whole file, byte for byte;
// - "part": the block's lines appear in the file as one run of lines;
// - "excerpt": every line of the block appears in the file, in the same
//   order, with other lines of the file allowed between them.
// Each guide must have exactly the number of fenced code blocks given in
// `blockCounts`, so a block added later does not go unchecked.
// Usage: node scripts/check-guides.mjs
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guides = 'docs/docs/how-to-guides';
const demo = 'packages/demo/src';

const blockCounts = {
  'add-tooltips-to-a-block.md': 3,
  'tooltips-in-cards.md': 4,
};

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
    mode: 'excerpt',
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

/** The text of a file, or null when it cannot be read. */
function read(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** The fenced code blocks of a Markdown file, with their language and first line. */
function codeBlocks(text) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const open = /^```([\w-]*)\s*$/.exec(lines[i]);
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

/** The lines of a text without the empty string after its final newline. */
function linesOf(text) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

const show = (line, end) => JSON.stringify(line ?? end);

function equal(wanted, file) {
  const length = Math.max(wanted.length, file.length);
  for (let i = 0; i < length; i += 1) {
    if (wanted[i] !== file[i]) {
      return `line ${i + 1} differs:\n  guide: ${show(wanted[i], '(end of block)')}\n  file:  ${show(file[i], '(end of file)')}`;
    }
  }
  return null;
}

function part(wanted, file) {
  const starts = file.flatMap((line, index) =>
    line === wanted[0] ? [index] : [],
  );
  if (starts.length === 0) {
    return `the block's first line is not in the file: ${show(wanted[0])}`;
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
  return `line ${i + 1} of the block differs (file line ${best.index + i + 1}):\n  guide: ${show(wanted[i])}\n  file:  ${show(file[best.index + i], '(end of file)')}`;
}

function excerpt(wanted, file) {
  let next = 0;
  for (let i = 0; i < wanted.length; i += 1) {
    const found = file.indexOf(wanted[i], next);
    if (found === -1) {
      const after = next === 0 ? '' : ` after file line ${next}`;
      return `line ${i + 1} of the block is not in the file${after}: ${show(wanted[i])}`;
    }
    next = found + 1;
  }
  return null;
}

const compare = { equal, part, excerpt };
const problems = [];

for (const [guide, count] of Object.entries(blockCounts)) {
  const path = relative(root, resolve(root, guides, guide));
  const text = read(resolve(root, guides, guide));
  if (text === null) {
    problems.push(`${path} does not exist.`);
    continue;
  }
  const found = codeBlocks(text).length;
  if (found !== count) {
    problems.push(
      `${path} has ${found} code blocks, the check expects ${count}. Add the new block to the checks of scripts/check-guides.mjs, or remove the old one.`,
    );
  }
}

for (const check of checks) {
  const guidePath = resolve(root, guides, check.guide);
  const filePath = resolve(root, demo, check.file);
  const guideText = read(guidePath);
  if (guideText === null) continue; // reported above
  const block = codeBlocks(guideText)[check.block];
  const where = `${relative(root, guidePath)}, code block ${check.block + 1}`;
  const at = block ? ` (starts at line ${block.line})` : '';
  const fileText = read(filePath);
  let problem;
  if (!block) {
    problem = 'the guide has no such code block';
  } else if (block.lang !== check.lang) {
    problem = `the block is "${block.lang}", expected "${check.lang}"; did the guide's blocks move?`;
  } else if (fileText === null) {
    problem = 'the demo file does not exist';
  } else {
    problem = compare[check.mode](block.lines, linesOf(fileText));
  }
  if (problem) {
    problems.push(
      `${where}${at} does not show ${relative(root, filePath)}: ${problem}`,
    );
  }
}

if (problems.length) {
  problems.forEach((problem) => console.error(problem));
  console.error(
    `\n${problems.length} problem(s): the guides differ from the demo add-on.`,
  );
  console.error(
    'Change the guide and the demo file together, so the guide shows tested code.',
  );
  process.exit(1);
}
console.log(
  `The guides show the demo's code: ${checks.length} code blocks checked.`,
);
