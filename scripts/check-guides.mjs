#!/usr/bin/env node
// Check that the how-to guides show the demo add-on's code.
// The guides present files of volto/demo/src, and the guide "Choose
// where tooltips appear" the development setup's volto/volto.config.js. Each
// entry below names a code block of a guide (counted from 0 in the order of
// the page) and the file it shows: `file`, a file of the demo add-on, or
// `path`, a file of the repository. It compares them in one of three modes:
// - "equal": the block is the whole file, byte for byte;
// - "part": the block's lines appear in the file as one run of lines;
// - "excerpt": every line of the block appears in the file, in the same
//   order, with other lines of the file allowed between them.
// Each guide must have exactly the number of code blocks given in
// `blockCounts`, so a block added later does not go unchecked; a check of a
// guide without a number there is a problem too. A guide without code
// blocks has the number 0. The blocks are counted as MyST reads them, see
// `codeBlocks`.
// Usage: node scripts/check-guides.mjs
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guides = 'docs/docs/how-to-guides';
const demo = 'volto/demo/src';

const blockCounts = {
  'add-tooltips-to-a-block.md': 3,
  'tooltips-in-cards.md': 4,
  'replace-or-wrap-the-trigger.md': 2,
  'style-the-tooltips.md': 2,
  'choose-where-tooltips-appear.md': 3,
  'troubleshoot-a-missing-tooltip.md': 0,
  'write-a-glossary.md': 0,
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
  {
    guide: 'replace-or-wrap-the-trigger.md',
    block: 0,
    lang: 'tsx',
    file: 'MarkedTrigger.tsx',
    mode: 'equal',
  },
  {
    guide: 'replace-or-wrap-the-trigger.md',
    block: 1,
    lang: 'ts',
    file: 'trigger.ts',
    mode: 'equal',
  },
  {
    guide: 'style-the-tooltips.md',
    block: 0,
    lang: 'css',
    file: 'glossary-theme.css',
    mode: 'part',
  },
  {
    guide: 'style-the-tooltips.md',
    block: 1,
    lang: 'css',
    file: 'glossary-theme.css',
    mode: 'part',
  },
  {
    guide: 'choose-where-tooltips-appear.md',
    block: 0,
    lang: 'tsx',
    file: 'NoTooltips.tsx',
    mode: 'equal',
  },
  {
    guide: 'choose-where-tooltips-appear.md',
    block: 1,
    lang: 'ts',
    file: 'tooltipArea.ts',
    mode: 'equal',
  },
  {
    guide: 'choose-where-tooltips-appear.md',
    block: 2,
    lang: 'js',
    path: 'volto/volto.config.js',
    mode: 'excerpt',
  },
];

/** The text of a file of the repository, or null when it cannot be read. */
function readFromRepository(path) {
  try {
    return readFileSync(resolve(root, path), 'utf8');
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

/** Refuses what the check cannot read as MyST reads it, with the line. */
function refuse(line, reason) {
  throw new Error(`line ${line}: ${reason}`);
}

/** The width of a line's indentation, a tab up to the next multiple of 4. */
function indentation(line) {
  let width = 0;
  for (const character of line) {
    if (character === ' ') width += 1;
    else if (character === '\t') width += 4 - (width % 4);
    else break;
  }
  return width;
}

/**
 * The opening of a fence at the start of `text`, or null: a run of at least
 * three backticks or tildes, or of three colons (MyST's colon fence). The
 * info string of a backtick fence holds no backtick, as in CommonMark.
 */
function fenceOpening(text) {
  const match = /^(`{3,}|~{3,}|:{3,})(.*)$/.exec(text);
  if (!match) return null;
  const [, marker, rest] = match;
  const info = rest.trim();
  if (marker[0] === '`' && info.includes('`')) return null;
  return { marker, info };
}

/** Whether `line` closes a fence opened with `marker` in `context`. */
function closes(line, marker, context) {
  const match = /^[ \t]*(`{3,}|~{3,}|:{3,})[ \t]*$/.exec(line);
  return (
    !!match &&
    indentation(line) - context <= 3 &&
    match[1][0] === marker[0] &&
    match[1].length >= marker.length
  );
}

/**
 * The lines of a fence's content without the indentation of its opening,
 * which CommonMark removes up to that width.
 */
function dedent(lines, indent, firstLine) {
  return lines.map((line, index) => {
    let cut = 0;
    while (cut < indent && line[cut] === ' ') cut += 1;
    if (cut < indent && line[cut] === '\t') {
      refuse(
        firstLine + index,
        "a tab in the indentation of a fence's content",
      );
    }
    return line.slice(cut);
  });
}

/** A list marker at the start of `text`: its width up to the item's content. */
function listMarker(text) {
  const match = /^([-+*]|\d{1,9}[.)])( *)(.*)$/.exec(text);
  if (!match || (match[2] === '' && match[3] !== '')) return null;
  const [, marker, spaces, rest] = match;
  // An empty item, or content indented five spaces or more, starts one
  // space after the marker.
  const width =
    rest === '' || spaces.length > 4
      ? marker.length + 1
      : marker.length + spaces.length;
  return { width, rest };
}

const THEMATIC_BREAK = /^([-*_])( *\1){2,} *$/;
const HEADING = /^#{1,6}(\s|$)/;
const QUOTED_FENCE =
  /^(?:> ?)+ *(?:(?:[-+*]|\d{1,9}[.)]) +)?(?:`{3,}|~{3,}|:{3,})/;

/** Whether a directive's option line, as MyST tells them. */
const isOptionLine = (line) => {
  const text = line.trimStart();
  return text.startsWith(':') && !text.startsWith(':::');
};

/**
 * The index of the first line of a directive's body after its options, as
 * MyST reads them: a block of `:name: value` lines, or a YAML block between
 * two lines of `---`, then one blank line, which MyST drops too.
 */
function bodyStart(content, firstLine) {
  let start = 0;
  if (content[0]?.startsWith('---')) {
    const close = content.findIndex(
      (line, index) => index > 0 && line.startsWith('---'),
    );
    if (close === -1) {
      refuse(firstLine, 'the options block --- does not close');
    }
    if (content[close].replace(/^-+/, '').trim()) {
      refuse(firstLine + close, 'text after the --- that closes the options');
    }
    start = close + 1;
  } else {
    while (start < content.length && isOptionLine(content[start])) start += 1;
  }
  if (start < content.length && !content[start].trim()) start += 1;
  return start;
}

/**
 * The code blocks of a MyST Markdown text, in the order of the page, with
 * their language, first line (counted from 1) and lines, as MyST reads them:
 * - a fence of three or more backticks or tildes, indented less than four
 *   spaces beyond its context, the page or a list item; only a line of the
 *   same character, at least as long and as little indented, closes it, so
 *   a longer fence may show a shorter one;
 * - a directive `code-block`, `code` or `sourcecode`, whose argument is the
 *   language, without its options and the blank line after them.
 * The content of an admonition or a version directive, in a fence of
 * backticks, tildes or colons, is MyST Markdown, and its code blocks count.
 * It refuses, with the line, what it cannot read as MyST does: a fence that
 * does not close or ends with its list item, a fence indented four spaces or
 * more beyond its context, indented code without a fence, a fence inside a
 * block quote or on the line of a list marker, a colon fence without a
 * directive, and any other directive, of which the check cannot tell
 * whether it holds a code block.
 */
export function codeBlocks(text, first = 1) {
  const blocks = [];
  const lines = text.split('\n');
  // The content columns of the open list items, innermost last.
  const items = [];
  // What the previous line was: a blank line, paragraph text, or another
  // block. Text lets a less indented line continue a list item's paragraph.
  let previous = 'blank';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const at = first + i;
    if (!line.trim()) {
      previous = 'blank';
      continue;
    }
    const indent = indentation(line);
    const rest = line.trimStart();
    const open = fenceOpening(rest);
    const marker = open ? null : listMarker(rest);
    const startsBlock =
      !!open ||
      !!marker ||
      rest.startsWith('>') ||
      HEADING.test(rest) ||
      THEMATIC_BREAK.test(rest);
    // A less indented line ends the list items it is not part of, unless
    // it continues their paragraph.
    while (items.length > 0 && indent < items.at(-1)) {
      if (previous === 'text' && !startsBlock) break;
      items.pop();
    }
    const context = items.at(-1) ?? 0;
    const beyond = indent - context;
    if (beyond >= 4) {
      if (open) {
        refuse(
          at,
          `a fence indented ${beyond} spaces in its context; MyST reads it as indented code or as text`,
        );
      }
      if (previous !== 'text') {
        refuse(
          at,
          'indented code without a fence; the check reads fences only',
        );
      }
      previous = 'text';
      continue;
    }
    if (rest.startsWith('>')) {
      if (QUOTED_FENCE.test(rest)) {
        refuse(
          at,
          'a fence inside a block quote; the check does not read block quotes',
        );
      }
      previous = 'text';
      continue;
    }
    if (marker) {
      if (fenceOpening(marker.rest)) {
        refuse(at, 'a fence on the line of a list marker');
      }
      items.push(indent + marker.width);
      previous = marker.rest ? 'text' : 'blank';
      continue;
    }
    if (!open) {
      previous =
        HEADING.test(rest) || THEMATIC_BREAK.test(rest) ? 'other' : 'text';
      continue;
    }

    let end = i + 1;
    for (; end < lines.length; end += 1) {
      const inside = lines[end];
      if (!inside.trim()) continue;
      if (context > 0 && indentation(inside) < context) {
        refuse(
          first + end,
          `the fence of line ${at} ends with its list item here, without a closing line`,
        );
      }
      if (closes(inside, open.marker, context)) break;
    }
    if (end === lines.length) {
      refuse(
        at,
        `the fence ${open.marker} does not close; close it with a line of at least ${open.marker.length} ${open.marker[0]}`,
      );
    }
    const content = dedent(lines.slice(i + 1, end), indent, at + 1);
    // MyST takes the first word of the info string in braces as a directive.
    const name = /^\{([^\s}]+)\}(?:\s+(.*))?$/.exec(open.info);
    if (!name) {
      if (open.marker[0] === ':') {
        refuse(
          at,
          'a colon fence without a directive; the check knows colon fences only for directives',
        );
      }
      blocks.push({
        lang: open.info.split(/\s+/)[0],
        line: at + 1,
        lines: content,
      });
    } else if (CODE_DIRECTIVES.has(name[1])) {
      const start = bodyStart(content, at + 1);
      blocks.push({
        lang: (name[2] ?? '').split(/\s+/)[0],
        line: at + 1 + start,
        lines: content.slice(start),
      });
    } else if (MARKDOWN_DIRECTIVES.has(name[1])) {
      const start = bodyStart(content, at + 1);
      blocks.push(
        ...codeBlocks(content.slice(start).join('\n'), at + 1 + start),
      );
    } else {
      refuse(
        at,
        `the check does not know whether the directive {${name[1]}} holds code blocks; add it to scripts/check-guides.mjs`,
      );
    }
    previous = 'other';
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

/**
 * Checks the guides against the demo's files. `read` takes a path relative
 * to the repository and gives the file's text, or null. Every check either
 * runs or is the reason of a problem; `ran` counts the checks that ran.
 */
export function checkGuides({ blockCounts, checks, read }) {
  const problems = [];
  // The code blocks of each guide, or null when a problem keeps the check
  // from reading them, which is then reported once.
  const blocksOf = new Map();
  const blocks = (guide) => {
    if (!blocksOf.has(guide)) {
      const path = `${guides}/${guide}`;
      const text = read(path);
      let found = null;
      if (text === null) {
        problems.push(`${path} does not exist.`);
      } else {
        try {
          found = codeBlocks(text);
        } catch (error) {
          problems.push(`${path}, ${error.message}.`);
        }
      }
      blocksOf.set(guide, found);
    }
    return blocksOf.get(guide);
  };

  for (const [guide, count] of Object.entries(blockCounts)) {
    const found = blocks(guide);
    if (found && found.length !== count) {
      problems.push(
        `${guides}/${guide} has ${found.length} code blocks, the check expects ${count}. Add the new block to the checks of scripts/check-guides.mjs, or remove the old one.`,
      );
    }
  }

  let ran = 0;
  for (const check of checks) {
    const guidePath = `${guides}/${check.guide}`;
    const filePath = check.path ?? `${demo}/${check.file}`;
    if (!Object.hasOwn(blockCounts, check.guide)) {
      problems.push(
        `${guidePath}: blockCounts gives no number of code blocks for this guide, which a check names. Add it, so a block added later does not go unchecked.`,
      );
    }
    const found = blocks(check.guide);
    if (!found) continue; // the problem is reported by blocks()
    ran += 1;
    const block = found[check.block];
    const where = `${guidePath}, code block ${check.block + 1}`;
    const at = block ? ` (starts at line ${block.line})` : '';
    const fileText = read(filePath);
    let problem;
    if (!block) {
      problem = 'the guide has no such code block';
    } else if (!Object.hasOwn(compare, check.mode)) {
      problem = `the check has an unknown mode "${check.mode}"`;
    } else if (block.lang !== check.lang) {
      problem = `the block is "${block.lang}", expected "${check.lang}"; did the guide's blocks move?`;
    } else if (fileText === null) {
      problem = 'the file does not exist';
    } else {
      problem = compare[check.mode](block.lines, linesOf(fileText));
    }
    if (problem) {
      problems.push(`${where}${at} does not show ${filePath}: ${problem}`);
    }
  }
  return { problems, ran };
}

/**
 * Whether this module is the script Node was started with. Node runs a
 * script under its real path, while the path it was given may run through
 * a symlink; both are compared as real paths. The release scripts have the
 * same guard in scripts/release/main.mjs.
 */
function isMain() {
  return (
    !!process.argv[1] &&
    realpathSync(process.argv[1]) ===
      realpathSync(fileURLToPath(import.meta.url))
  );
}

if (isMain()) {
  const { problems, ran } = checkGuides({
    blockCounts,
    checks,
    read: readFromRepository,
  });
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
  console.log(`The guides show the demo's code: ${ran} checks passed.`);
}
