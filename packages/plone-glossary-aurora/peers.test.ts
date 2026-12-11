// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';

// Each peer of the adapter must be installed once in the Aurora app of this
// repository, so that the adapter and Plone Aurora share one copy of it. A
// second copy of @plone/registry, for example, has a configuration of its
// own, which stays empty. pnpm makes a second copy of a package when one of
// its peers resolves to another version in another place: a development
// dependency of the adapter, such as vitest with its own vite, can bring that
// version along. Every copy is a snapshot of the app's lockfile.

const packageRoot = path.resolve(__dirname);
const lockfile = path.resolve(packageRoot, '../../aurora/pnpm-lock.yaml');

const manifest = JSON.parse(
  fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'),
) as { peerDependencies: Record<string, string> };

/**
 * The package names of the snapshots in the lockfile `text`, one per copy.
 * A key reads `name@version(peers)`, quoted when it starts with `@`.
 */
function snapshotNames(text: string): string[] {
  const section = text.slice(text.indexOf('\nsnapshots:\n'));
  return section
    .split('\n')
    .filter((line) => /^ {2}\S/.test(line))
    .map((line) => {
      const key = line.trim().replace(/^'/, '');
      return key.slice(0, key.indexOf('@', 1));
    });
}

describe("the copies of the adapter's peers in the Aurora app", () => {
  const names = snapshotNames(fs.readFileSync(lockfile, 'utf8'));

  it.each(Object.keys(manifest.peerDependencies))('%s has one', (peer) => {
    expect(names.filter((name) => name === peer)).toHaveLength(1);
  });

  it('are counted per snapshot', () => {
    const text = [
      'packages:',
      '',
      '  react@19.3.1:',
      '',
      'snapshots:',
      '',
      "  '@plone/registry@4.0.0-alpha.12(vite@7.3.8)':",
      '    dependencies:',
      '      react: 19.3.1',
      '',
      "  '@plone/registry@4.0.0-alpha.12(vite@8.4.2)': {}",
      '',
      '  react@19.3.1: {}',
      '',
    ].join('\n');
    expect(snapshotNames(text)).toEqual([
      '@plone/registry',
      '@plone/registry',
      'react',
    ]);
  });
});
