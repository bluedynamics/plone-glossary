// Reading and comparing npm tarballs without extracting them.
//
// The reader is strict. It accepts exactly what `pnpm pack` writes for this
// package and refuses everything else, naming the entry and the reason: one
// gzip member without optional header fields and without trailing data;
// ustar 00 headers with a valid checksum; regular files only, with the mode
// 644 or 755 and a plain path below package/ that occurs once (also when
// case is ignored); every number spelled exactly as pnpm spells it; empty
// link name, owner and group names, prefix, and unused header bytes; zero
// padding; and an end of two or more zero blocks with nothing after it. npm extracts with node-tar, which reads some archives
// differently, for example past a single zero block, around a header with a
// wrong checksum, or with a later duplicate winning. An archive that two
// readers could read differently is refused here.
//
// Two tarballs have the same contents when they hold the same files with the
// same modes, every file but package/package.json has the same bytes, and
// package/package.json is the same data in any order of its keys: `pnpm
// pack` writes the replaced workspace: entries of devDependencies in a random
// order. The other header fields are checked but not compared: npm ignores
// the owner (uid, gid, uname, gname) and the modification time when it
// extracts, pnpm writes a fixed time, and device numbers only matter for
// device entries, which are refused.
import { crc32, inflateRawSync } from 'node:zlib';

const MANIFEST = 'package/package.json';
const BLOCK = 512;
const END = 2 * BLOCK;
const MAX_UNPACKED = 64 * 1024 * 1024;
const MODES = [0o644, 0o755];
// package/ and one or more segments of these characters, none of them . or ..
const PATH = /^package(?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._-]+)+$/;
// The numbers of a header, where they are, and how pnpm spells them.
// node-tar (header.js, `decode`) reads mode, uid, gid, and the device numbers
// as 8 bytes, size and mtime as 12, and the checksum as 12 bytes from its
// start: its own 8, the type byte, and 3 bytes of the link name. Each field
// is cut at its first NUL and then trimmed. With these spellings every field
// ends inside its own bytes, at a NUL or at the end of a 12-byte field, so
// node-tar reads each with the same width and value as this reader. The
// reader accepts no field whose bytes node-tar would read with another width
// or meaning: the name (100 bytes) must end with NULs only, and the link
// name, owner and group names, prefix, and bytes 500 to 511, which node-tar
// reads as a prefix or as access and change times, must be zero.
const SIX = [/^[0-7]{6} \0$/, 'six octal digits, a space, and a NUL'];
const ELEVEN = [/^[0-7]{11} $/, 'eleven octal digits and a space'];
const NUMBERS = {
  checksum: [148, 8, SIX],
  mode: [100, 8, SIX],
  uid: [108, 8, SIX],
  gid: [116, 8, SIX],
  size: [124, 12, ELEVEN],
  mtime: [136, 12, ELEVEN],
  devmajor: [329, 8, SIX],
  devminor: [337, 8, SIX],
};
const TYPES = {
  '\0': 'an old-style file',
  1: 'a hard link',
  2: 'a symbolic link',
  3: 'a character device',
  4: 'a block device',
  5: 'a directory',
  6: 'a FIFO',
  7: 'a contiguous file',
  x: 'a pax header',
  g: 'a global pax header',
  L: 'a GNU long name',
  K: 'a GNU long link name',
  S: 'a GNU sparse file',
};

const zero = (bytes) => bytes.every((byte) => byte === 0);

// The tar archive inside one gzip member, refused when anything else is there.
function gunzip(gzipped) {
  if (
    gzipped.length < 18 ||
    gzipped[0] !== 0x1f ||
    gzipped[1] !== 0x8b ||
    gzipped[2] !== 8
  ) {
    throw new Error('The tarball is not gzip.');
  }
  if (gzipped[3] !== 0) {
    throw new Error(
      `The tarball's gzip header has optional fields (flags ${gzipped[3]}), which a pack does not write.`,
    );
  }
  const body = gzipped.subarray(10, gzipped.length - 8);
  let result;
  try {
    result = inflateRawSync(body, {
      info: true,
      maxOutputLength: MAX_UNPACKED,
    });
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new Error('The tarball is larger than 64 MiB unpacked.');
    }
    throw new Error(`The tarball's gzip stream is broken: ${error.message}.`);
  }
  if (result.engine.bytesWritten !== body.length) {
    throw new Error(
      'The tarball has data after the gzip stream, such as a second gzip member.',
    );
  }
  const data = result.buffer;
  if (
    crc32(data) !== gzipped.readUInt32LE(gzipped.length - 8) ||
    data.length !== gzipped.readUInt32LE(gzipped.length - 4)
  ) {
    throw new Error(
      "The tarball's gzip checksum or length does not match its content.",
    );
  }
  return data;
}

// The files of a gzipped tarball by their path, each with its mode and data.
export function readTarball(gzipped) {
  const data = gunzip(gzipped);
  if (data.length % BLOCK !== 0) {
    throw new Error(
      'The tarball is not a whole number of 512-byte blocks unpacked.',
    );
  }
  const files = new Map();
  const seen = new Set();
  let offset = 0;
  for (let index = 1; offset + BLOCK <= data.length; index += 1) {
    const block = data.subarray(offset, offset + BLOCK);
    if (zero(block)) {
      const rest = data.subarray(offset);
      if (!zero(rest)) {
        throw new Error(
          'The tarball has data after the first zero block, which npm would read on.',
        );
      }
      if (rest.length < END) {
        throw new Error('The tarball has no end of two zero blocks.');
      }
      return files;
    }
    const nameField = block.subarray(0, 100);
    const nameEnd = nameField.indexOf(0);
    if (nameEnd !== -1 && !zero(nameField.subarray(nameEnd))) {
      throw new Error(
        `The tarball's entry ${index} has bytes after the end of its name.`,
      );
    }
    const name = nameField.toString(
      'latin1',
      0,
      nameEnd === -1 ? 100 : nameEnd,
    );
    const where = `The tarball's entry ${index} (${JSON.stringify(name).slice(1, -1)})`;
    const refuse = (reason) => {
      throw new Error(`${where} ${reason}.`);
    };

    const numbers = {};
    for (const [key, [start, length, [spelling, words]]] of Object.entries(
      NUMBERS,
    )) {
      const text = block.toString('latin1', start, start + length);
      if (!spelling.test(text)) {
        refuse(
          `has the field ${key} spelled ${JSON.stringify(text)}, but a pack writes ${words}`,
        );
      }
      numbers[key] = parseInt(text, 8);
    }
    let sum = 8 * 0x20;
    for (let at = 0; at < BLOCK; at += 1) {
      sum += at >= 148 && at < 156 ? 0 : block[at];
    }
    if (numbers.checksum !== sum) {
      refuse('has a wrong header checksum');
    }
    if (block.toString('latin1', 257, 265) !== 'ustar\u000000') {
      refuse('is not ustar 00 (its magic and version)');
    }
    const type = String.fromCharCode(block[156]);
    if (type !== '0') {
      refuse(
        `is ${TYPES[type] ?? `an entry of type ${type}`}, not a regular file`,
      );
    }
    if (!zero(block.subarray(157, 257))) {
      refuse('has a link name');
    }
    if (!zero(block.subarray(345, 500))) {
      refuse('has a prefix, which a pack of this package leaves empty');
    }
    if (!zero(block.subarray(500, BLOCK))) {
      refuse('has bytes in the unused end of its header');
    }
    if (!zero(block.subarray(265, 329))) {
      refuse('has an owner or group name, which a pack leaves empty');
    }
    if (!MODES.includes(numbers.mode)) {
      refuse(`has the mode ${numbers.mode.toString(8)}, not 644 or 755`);
    }
    if (!PATH.test(name)) {
      refuse('has a path that is not a plain path below package/');
    }
    if (seen.has(name.toLowerCase())) {
      refuse('repeats the path of an earlier entry, also when case is ignored');
    }
    seen.add(name.toLowerCase());

    const start = offset + BLOCK;
    const end = start + numbers.size;
    const next = start + Math.ceil(numbers.size / BLOCK) * BLOCK;
    if (next > data.length) {
      refuse('has a size that runs past the end of the archive');
    }
    if (!zero(data.subarray(end, next))) {
      refuse('has bytes in the padding after its content');
    }
    files.set(name, {
      mode: numbers.mode,
      data: Buffer.from(data.subarray(start, end)),
    });
    offset = next;
  }
  throw new Error('The tarball has no end of two zero blocks.');
}

const canonical = (value) => {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
};

// Whether two JSON texts hold the same data, in any order of the keys.
export const sameData = (first, second) => {
  try {
    return (
      JSON.stringify(canonical(JSON.parse(first))) ===
      JSON.stringify(canonical(JSON.parse(second)))
    );
  } catch {
    return false;
  }
};

// The differences between the contents of two tarballs read by readTarball,
// an empty list when they have the same contents.
export function compareContents(first, second) {
  const differences = [];
  const paths = [...new Set([...first.keys(), ...second.keys()])].sort();
  for (const path of paths) {
    const a = first.get(path);
    const b = second.get(path);
    if (b === undefined) {
      differences.push(`${path} is only in the first`);
    } else if (a === undefined) {
      differences.push(`${path} is only in the second`);
    } else {
      if (a.mode !== b.mode) {
        differences.push(
          `${path} has the mode ${a.mode.toString(8)} in the first, ${b.mode.toString(8)} in the second`,
        );
      }
      if (
        path === MANIFEST ? !sameData(a.data, b.data) : !a.data.equals(b.data)
      ) {
        differences.push(`${path} differs`);
      }
    }
  }
  return differences;
}
