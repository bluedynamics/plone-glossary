// Test fixtures of the release scripts: npm tarballs built in memory, with
// the headers that pnpm 10 writes for this package, and hooks to break one
// thing at a time.
import { gzipSync } from 'node:zlib';

const octal = (value, digits, end) =>
  `${value.toString(8).padStart(digits, '0')}${end}`;

// A 512-byte ustar header. `patch` changes the block before the checksum
// is written; `checksumOffset` makes the checksum wrong; `checksum` spells
// the checksum's value into its 8 bytes.
export function header(
  name,
  size,
  {
    type = '0',
    mode = 0o644,
    patch = () => {},
    checksumOffset = 0,
    checksum = (value) => octal(value, 6, ' \0'),
  } = {},
) {
  const block = Buffer.alloc(512);
  block.write(name, 0, 'latin1');
  block.write(octal(mode, 6, ' \0'), 100);
  block.write('000000 \0', 108);
  block.write('000000 \0', 116);
  block.write(octal(size, 11, ' '), 124);
  block.write('03560116604 ', 136);
  block.write(type, 156);
  block.write('ustar\u000000', 257);
  block.write('000000 \0', 329);
  block.write('000000 \0', 337);
  patch(block);
  block.fill(0x20, 148, 156);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(checksum(sum + checksumOffset), 148, 'latin1');
  return block;
}

// A header, the content, and the zero padding to the next block.
export function entry(name, content, options = {}) {
  const data = Buffer.from(content);
  return Buffer.concat([
    header(name, data.length, options),
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
}

// An uncompressed archive of entries, ended by two zero blocks.
export const archive = (entries, end = Buffer.alloc(1024)) =>
  Buffer.concat([...entries, end]);

// A gzipped archive of [name, content, options] entries.
export const tarball = (entries) =>
  gzipSync(
    archive(
      entries.map(([name, content, options]) => entry(name, content, options)),
    ),
  );
