#!/usr/bin/env node
// Check that the how-to guides show the demo add-on's code.
// The guides "Add tooltips to a block" and "Show tooltips in cards" present
// files of packages/demo/src. Each entry below names a code block of a guide
// (counted from 0 in the order of the page) and the demo file it shows:
// - "equal": the block is the whole file, byte for byte;
// - "part": the block's lines appear in the file as one run of lines;
// - "excerpt": every line of the block appears in the file, in the same
//   order, with other lines of the file allowed between them.
// Each guide must have exactly the number of code blocks given in
// `blockCounts`, so a block added later does not go unchecked. The blocks
// are counted as MyST reads them, see `codeBlocks`.
// Usage: node scripts/check-guides.mjs
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

/** The directives whose content is a code block. */
const CODE_DIRECTIVES = new Set(['code-block', 'code', 'sourcecode']);

/** The directives whose content is MyST Markdown, which may hold code blocks. */
const MARKDOWN_DIRECTIVES = new Set([
  'admonition',
  'attention',
  'caution',
  'danger',
  'deprecated',
  'error',
  'hint',
  'important',
  'note',
  'seealso',
  'tip',
  'versionadded',
  'versionchanged',
  'versionremoved',
  'warning',
]);

/**
 * The opening of a fence in `line`, or null: a run of at least three
 * backticks or tildes, or of three colons (MyST's colon fence), after any
 * indentation, so a fence inside a list item or a directive counts too. The
 * info string of a backtick fence holds no backtick, as in CommonMark.
 */
function fenceOpening(line) {
  const match = /^([ \t]*)(`{3,}|~{3,}|:{3,})(.*)$/.exec(line);
  if (!match) return null;
  const [, indent, marker, rest] = match;
  const info = rest.trim();
  if (marker[0] === '`' && info.includes('`')) return null;
  return { indent: indent.length, marker, info };
}

/** Whether `line` closes a fence opened with `marker`. */
function closes(line, marker) {
  const match = /^[ \t]*(`{3,}|~{3,}|:{3,})[ \t]*$/.exec(line);
  return (
    !!match && match[1][0] === marker[0] && match[1].length >= marker.length
  );
}

/** The lines of a fence's content, without the indentation of its opening. */
function dedent(lines, indent) {
  return lines.map((line) => {
    let cut = 0;
    while (cut < indent && line[cut] === ' ') cut += 1;
    return line.slice(cut);
  });
}

/**
 * The code blocks of a MyST Markdown text, in the order of the page, with
 * their language, first line (counted from 1) and lines:
 * - a fence of three or more backticks or tildes, at any indentation; only a
 *   line of the same character, at least as long, closes it, so a longer
 *   fence may show a shorter one;
 * - a directive `code-block`, `code` or `sourcecode`, whose argument is the
 *   language; its options (`:name: value`) are not part of the block.
 * The content of an admonition or a version directive, in a fence of
 * backticks, tildes or colons, is MyST Markdown, and its code blocks count.
 * It throws, with the line, for a fence that does not close, a colon fence
 * without a directive, and any other directive: the check cannot tell
 * whether such a directive holds a code block. Indented code without a
 * fence is not counted; the Plone documentation style names the lexer of
 * every code block, which takes a fence.
 */
export function codeBlocks(text, first = 1) {
  const blocks = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const open = fenceOpening(lines[i]);
    if (!open) continue;
    const at = first + i;
    let end = i + 1;
    while (end < lines.length && !closes(lines[end], open.marker)) end += 1;
    if (end === lines.length) {
      throw new Error(
        `line ${at}: the fence ${open.marker} does not close; close it with a line of at least ${open.marker.length} ${open.marker[0]}`,
      );
    }
    const content = dedent(lines.slice(i + 1, end), open.indent);
    const directive = /^\{([\w-]+)\}\s*(.*)$/.exec(open.info);
    if (!directive) {
      if (open.marker[0] === ':') {
        throw new Error(
          `line ${at}: a colon fence without a directive; the check knows colon fences only for directives`,
        );
      }
      blocks.push({
        lang: open.info.split(/\s+/)[0],
        line: at + 1,
        lines: content,
      });
    } else if (CODE_DIRECTIVES.has(directive[1])) {
      let options = 0;
      while (options < content.length && /^:[\w-]+:/.test(content[options])) {
        options += 1;
      }
      blocks.push({
        lang: directive[2].split(/\s+/)[0],
        line: at + 1 + options,
        lines: content.slice(options),
      });
    } else if (MARKDOWN_DIRECTIVES.has(directive[1])) {
      blocks.push(...codeBlocks(content.join('\n'), at + 1));
    } else {
      throw new Error(
        `line ${at}: the check does not know whether the directive {${directive[1]}} holds code blocks; add it to scripts/check-guides.mjs`,
      );
    }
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

/** The problems of the guides, each a message for the console. */
function check() {
  const problems = [];
  // The code blocks of each guide that could be read and counted.
  const blocksOf = {};

  for (const [guide, count] of Object.entries(blockCounts)) {
    const path = relative(root, resolve(root, guides, guide));
    const text = read(resolve(root, guides, guide));
    if (text === null) {
      problems.push(`${path} does not exist.`);
      continue;
    }
    let blocks;
    try {
      blocks = codeBlocks(text);
    } catch (error) {
      problems.push(`${path}, ${error.message}.`);
      continue;
    }
    blocksOf[guide] = blocks;
    if (blocks.length !== count) {
      problems.push(
        `${path} has ${blocks.length} code blocks, the check expects ${count}. Add the new block to the checks of scripts/check-guides.mjs, or remove the old one.`,
      );
    }
  }

  for (const check of checks) {
    const guidePath = resolve(root, guides, check.guide);
    const filePath = resolve(root, demo, check.file);
    const blocks = blocksOf[check.guide];
    if (!blocks) continue; // reported above
    const block = blocks[check.block];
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
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = check();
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
}
