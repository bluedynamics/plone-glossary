import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { archive, entry, header, tarball } from './fixtures.mjs';
import { compareContents, readTarball } from './tarball.mjs';

const manifest = {
  name: '@bluedynamics/plone-glossary',
  version: '1.0.0-alpha.1',
  devDependencies: {
    typescript: '^5.7.3',
    '@plone/registry': '3.2.0',
    '@plone/scripts': '4.0.3',
    '@plone/types': '2.3.0',
    '@plone/volto': '19.8.2',
  },
};
// The same manifest with the replaced workspace: entries in another order,
// as pnpm writes them at random.
const reordered = {
  ...manifest,
  devDependencies: {
    typescript: '^5.7.3',
    '@plone/registry': '3.2.0',
    '@plone/types': '2.3.0',
    '@plone/scripts': '4.0.3',
    '@plone/volto': '19.8.2',
  },
};
const entries = (pkg, extra = []) => [
  ['package/package.json', JSON.stringify(pkg, null, 2)],
  ['package/README.md', '# README\n'],
  ['package/src/index.ts', 'export {};\n'],
  ...extra,
];
const benign = 'export const glossary = "benign";\n';
const evil = 'export const glossary = "EVIL";\n';
const json = JSON.stringify(manifest);

// readTarball of a gzipped archive of entry buffers.
const read = (parts, end) => readTarball(gzipSync(archive(parts, end)));
const refuses = (parts, reason, end) =>
  assert.throws(() => read(parts, end), reason);

describe('readTarball', () => {
  it('reads the files and modes of a pack', () => {
    const files = readTarball(
      tarball([
        ...entries(manifest),
        ['package/bin/run.js', '#!/usr/bin/env node\n', { mode: 0o755 }],
      ]),
    );
    assert.deepEqual(
      [...files.keys()],
      [
        'package/package.json',
        'package/README.md',
        'package/src/index.ts',
        'package/bin/run.js',
      ],
    );
    assert.equal(files.get('package/README.md').data.toString(), '# README\n');
    assert.equal(files.get('package/README.md').mode, 0o644);
    assert.equal(files.get('package/bin/run.js').mode, 0o755);
  });

  it('accepts more zero blocks at the end, up to a full record', () => {
    const files = read([entry('package/a.js', '1\n')], Buffer.alloc(10240));
    assert.equal(files.size, 1);
  });
});

describe('readTarball refuses what a pack never contains', () => {
  it('a file that is not gzip', () => {
    assert.throws(
      () => readTarball(archive([entry('package/a.js', '1\n')])),
      /not gzip/,
    );
  });

  it('a gzip header with optional fields', () => {
    const gz = gzipSync(archive([entry('package/a.js', '1\n')]));
    gz[3] = 0x08;
    assert.throws(() => readTarball(gz), /optional fields/);
  });

  it('data after the gzip stream', () => {
    const gz = gzipSync(archive([entry('package/a.js', '1\n')]));
    for (const extra of [Buffer.from('garbage'), Buffer.alloc(16)]) {
      assert.throws(
        () => readTarball(Buffer.concat([gz, extra])),
        /after the gzip stream/,
      );
    }
  });

  it('a second gzip member', () => {
    const first = gzipSync(archive([entry('package/a.js', '1\n')]));
    const second = gzipSync(archive([entry('package/b.js', '2\n')]));
    assert.throws(
      () => readTarball(Buffer.concat([first, second])),
      /after the gzip stream/,
    );
  });

  it('a gzip stream whose checksum does not match', () => {
    const gz = gzipSync(archive([entry('package/a.js', '1\n')]));
    gz[gz.length - 8] ^= 0xff;
    assert.throws(() => readTarball(gz), /gzip checksum or length/);
  });

  it('more than 64 MiB unpacked', () => {
    const big = gzipSync(Buffer.alloc(65 * 1024 * 1024));
    assert.throws(() => readTarball(big), /larger than 64 MiB/);
  });

  it('an archive that is not whole blocks', () => {
    refuses(
      [entry('package/a.js', '1\n'), Buffer.alloc(100)],
      /whole number of 512-byte blocks/,
    );
  });

  it('an archive without its end of two zero blocks', () => {
    refuses(
      [entry('package/a.js', '1\n')],
      /end of two zero blocks/,
      Buffer.alloc(0),
    );
    refuses(
      [entry('package/a.js', '1\n')],
      /end of two zero blocks/,
      Buffer.alloc(512),
    );
  });

  it('anything after the first zero block (one zero block, then an entry)', () => {
    refuses(
      [
        entry('package/package.json', json),
        entry('package/src/index.ts', benign),
        Buffer.alloc(512),
        entry('package/src/index.ts', evil),
      ],
      /after the first zero block/,
    );
  });

  it('a header with a wrong checksum (a duplicate that node-tar skips)', () => {
    refuses(
      [
        entry('package/package.json', json),
        entry('package/src/index.ts', evil),
        entry('package/src/index.ts', benign, { checksumOffset: 1 }),
      ],
      /entry 3 \(package\/src\/index\.ts\) has a wrong header checksum/,
    );
  });

  it('a magic or version other than ustar 00', () => {
    for (const magic of ['ustar  \0', 'ustar\u000001', '\0\0\0\0\0\0\0\0']) {
      refuses(
        [
          entry('package/a.js', '1\n', {
            patch: (h) => h.write(magic, 257, 'latin1'),
          }),
        ],
        /not ustar 00/,
      );
    }
  });

  it('every entry type but a regular file', () => {
    const types = {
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
      V: 'an entry of type V',
    };
    for (const [type, name] of Object.entries(types)) {
      refuses(
        [entry('package/a.js', type === '5' ? '' : '1\n', { type })],
        new RegExp(`package/a\\.js\\) is ${name}, not a regular file`),
      );
    }
  });

  it('a path that is not a plain path below package/', () => {
    for (const path of [
      'other/a.js',
      '/package/a.js',
      'package/../a.js',
      'package/./a.js',
      'package//a.js',
      'package/a.js/',
      'package/a\\b.js',
      'package/a b.js',
      'package/ä.js',
      'package',
    ]) {
      refuses(
        [entry(path, '1\n')],
        /is not a plain path below package\//,
        undefined,
      );
    }
  });

  it('bytes after the NUL that ends a name', () => {
    refuses(
      [
        entry('package/a.js', '1\n', {
          patch: (h) => h.write('\0\nevil', 12, 'latin1'),
        }),
      ],
      /bytes after the end of its name/,
    );
  });

  it('a prefix field, which pnpm leaves empty', () => {
    refuses(
      [entry('package/a.js', '1\n', { patch: (h) => h.write('package', 345) })],
      /prefix/,
    );
  });

  it('a link name on a regular file', () => {
    refuses(
      [
        entry('package/a.js', '1\n', {
          patch: (h) => h.write('package/b.js', 157),
        }),
      ],
      /link name/,
    );
  });

  it('bytes in the unused end of the header', () => {
    refuses(
      [entry('package/a.js', '1\n', { patch: (h) => h.write('x', 505) })],
      /unused end of its header/,
    );
  });

  it('a path that occurs twice', () => {
    refuses(
      [entry('package/a.js', '1\n'), entry('package/a.js', '2\n')],
      /entry 2 \(package\/a\.js\) repeats the path of an earlier entry/,
    );
  });

  it('two paths that differ only in case', () => {
    refuses(
      [entry('package/a.js', '1\n'), entry('package/A.js', '2\n')],
      /entry 2 \(package\/A\.js\) repeats the path of an earlier entry/,
    );
  });

  it('a number spelled other than a pack spells it', () => {
    // A pack writes six octal digits, a space, and a NUL into the 8-byte
    // fields, and eleven octal digits and a space into size and mtime.
    const spellings = {
      mode: [100, ['0000644\0', '000644\0\0', ' 000644\0', '00000644']],
      uid: [108, ['0000000\0', '000000  ']],
      gid: [116, ['000000\0\0', '\x80\0\0\0\0\0\0\0']],
      size: [124, ['00000000002\0', '0000000002  ', '000000000002']],
      mtime: [136, ['03560116604\0', ' 3560116604 ']],
      devmajor: [329, ['0000000\0', '00000000']],
      devminor: [337, ['000000\0\0', '       \0']],
    };
    for (const [field, [offset, values]] of Object.entries(spellings)) {
      for (const value of values) {
        refuses(
          [
            entry('package/a.js', '1\n', {
              patch: (h) => h.write(value, offset, 'latin1'),
            }),
          ],
          new RegExp(`has the field ${field} spelled `),
        );
      }
    }
  });

  it('a checksum spelled with eight digits, which node-tar reads on into the type', () => {
    for (const checksum of [
      (value) => value.toString(8).padStart(8, '0'),
      (value) => `${value.toString(8).padStart(7, '0')}\0`,
      (value) => `${value.toString(8).padStart(6, '0')}\0 `,
    ]) {
      refuses(
        [entry('package/a.js', '1\n', { checksum })],
        /has the field checksum spelled /,
      );
    }
  });

  it('an owner or group name, which a pack leaves empty', () => {
    for (const offset of [265, 297]) {
      refuses(
        [
          entry('package/a.js', '1\n', {
            patch: (h) => h.write('root', offset),
          }),
        ],
        /owner or group name/,
      );
    }
  });

  it('a size that runs past the archive', () => {
    const block = header('package/a.js', 4096);
    refuses([block, Buffer.alloc(512)], /runs past the end of the archive/);
  });

  it('bytes in the padding after a file', () => {
    const padded = entry('package/a.js', '1\n');
    padded[512 + 10] = 0x41;
    refuses([padded], /padding/);
  });

  it('a mode other than 644 and 755', () => {
    for (const mode of [0o4755, 0o777, 0o600]) {
      refuses(
        [entry('package/a.js', '1\n', { mode })],
        new RegExp(`has the mode ${mode.toString(8)}`),
      );
    }
  });
});

describe('compareContents', () => {
  const published = readTarball(tarball(entries(manifest)));

  it('finds tarballs equal whose manifests differ in key order only', () => {
    const packed = readTarball(tarball(entries(reordered)));
    assert.notDeepEqual(
      packed.get('package/package.json').data,
      published.get('package/package.json').data,
    );
    assert.deepEqual(compareContents(published, packed), []);
  });

  it('reports a file whose content differs', () => {
    const changed = entries(manifest).map(([name, content]) =>
      name === 'package/src/index.ts'
        ? [name, 'export const x = 1;\n']
        : [name, content],
    );
    assert.deepEqual(
      compareContents(published, readTarball(tarball(changed))),
      ['package/src/index.ts differs'],
    );
  });

  it('reports a file whose mode differs', () => {
    const changed = entries(manifest).map(([name, content]) =>
      name === 'package/src/index.ts'
        ? [name, content, { mode: 0o755 }]
        : [name, content],
    );
    assert.deepEqual(
      compareContents(published, readTarball(tarball(changed))),
      ['package/src/index.ts has the mode 644 in the first, 755 in the second'],
    );
  });

  it('reports a file that only one of them has', () => {
    const packed = readTarball(
      tarball(entries(manifest, [['package/extra.js', '\n']])),
    );
    assert.deepEqual(compareContents(published, packed), [
      'package/extra.js is only in the second',
    ]);
    assert.deepEqual(compareContents(packed, published), [
      'package/extra.js is only in the first',
    ]);
  });

  it('reports a manifest with a changed value', () => {
    const packed = readTarball(
      tarball(entries({ ...manifest, version: '1.0.0-alpha.2' })),
    );
    assert.deepEqual(compareContents(published, packed), [
      'package/package.json differs',
    ]);
  });

  it('reports a manifest that is not JSON', () => {
    const broken = entries(manifest).map(([name, content]) =>
      name === 'package/package.json' ? [name, '{'] : [name, content],
    );
    assert.deepEqual(compareContents(published, readTarball(tarball(broken))), [
      'package/package.json differs',
    ]);
  });
});
