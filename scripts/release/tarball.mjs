// Reading and comparing npm tarballs without extracting them.
// `pnpm pack` writes the `workspace:` entries that it replaces in
// devDependencies in a random order, so two packs of the same commit can
// differ in their bytes. Two tarballs have the same contents when they hold
// the same files, every file but package/package.json has the same bytes,
// and package/package.json is the same data in any order of its keys.
import { gunzipSync } from 'node:zlib';

const MANIFEST = 'package/package.json';

const text = (buffer, start, length) => {
  const field = buffer.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? field.length : end).toString('utf8');
};

// The files of a gzipped tar archive, by their path in the archive. It reads
// ustar headers, pax path headers, and GNU long names, skips directories,
// and refuses links and other special entries, which npm never packs.
export function readTarball(gzipped) {
  const data = gunzipSync(gzipped);
  const files = new Map();
  let longPath = null;
  let offset = 0;
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }
    const size = parseInt(text(header, 124, 12).trim() || '0', 8);
    const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      const path = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      longPath = path ? path[1] : longPath;
    } else if (type === 'L') {
      longPath = text(body, 0, body.length);
    } else if (type !== 'g') {
      const prefix = text(header, 345, 155);
      const name = text(header, 0, 100);
      const path = longPath ?? (prefix ? `${prefix}/${name}` : name);
      longPath = null;
      if (type === '0' || type === '7') {
        files.set(path, Buffer.from(body));
      } else if (type !== '5') {
        throw new Error(`The tarball has an entry of type ${type}: ${path}.`);
      }
    }
  }
  return files;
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
    if (!second.has(path)) {
      differences.push(`${path} is only in the first`);
    } else if (!first.has(path)) {
      differences.push(`${path} is only in the second`);
    } else if (
      path === MANIFEST
        ? !sameData(first.get(path), second.get(path))
        : !first.get(path).equals(second.get(path))
    ) {
      differences.push(`${path} differs`);
    }
  }
  return differences;
}
