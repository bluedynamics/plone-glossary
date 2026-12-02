// Test fixtures of the release scripts: npm tarballs built in memory.
import { gzipSync } from 'node:zlib';

// A gzipped ustar archive of [name, content, type] entries.
export function tarball(entries) {
  const blocks = [];
  for (const [name, content, type = '0'] of entries) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name.slice(0, 100), 0);
    header.write('0000644\0', 100);
    header.write('0000000\0', 108);
    header.write('0000000\0', 116);
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
    header.write('00000000000\0', 136);
    header.write('        ', 148);
    header.write(type, 156);
    header.write('ustar\u000000', 257);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

// A pax header that gives the next entry a path longer than 100 bytes.
export function paxPath(path) {
  const record = ` path=${path}\n`;
  let length = record.length + String(record.length).length;
  if (String(length).length !== String(record.length).length) {
    length += 1;
  }
  return ['PaxHeader', `${length}${record}`, 'x'];
}
