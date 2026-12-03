import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// A script started through a path that runs through a symlink must run as
// it does through its real path: a release check that silently did nothing
// would pass.
describe('the release scripts started through a symlinked path', () => {
  const folder = fileURLToPath(new URL('.', import.meta.url));
  let temporary;
  let link;

  before(() => {
    temporary = mkdtempSync(join(tmpdir(), 'release-scripts-'));
    link = join(temporary, 'release');
    symlinkSync(folder, link, 'dir');
  });

  // The link only, never what it points to.
  after(() => {
    unlinkSync(link);
    rmdirSync(temporary);
  });

  const run = (script, args = [], input = '') =>
    spawnSync(process.execPath, [join(link, script), ...args], {
      input,
      encoding: 'utf8',
    });

  it('check.mjs reports its usage', () => {
    const result = run('check.mjs');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Usage: node scripts\/release\/check.mjs/);
  });

  it('check-tarball.mjs reports its usage', () => {
    const result = run('check-tarball.mjs');
    assert.equal(result.status, 1);
    assert.match(
      result.stdout,
      /Usage: node scripts\/release\/check-tarball.mjs/,
    );
  });

  it('compare-tarballs.mjs reports its usage', () => {
    const result = run('compare-tarballs.mjs');
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Usage: node scripts\/release\/compare-tarballs.mjs/,
    );
  });

  it('verify-staged.mjs reports its usage', () => {
    const result = run('verify-staged.mjs');
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Usage: node <clone>\/scripts\/release\/verify-staged.mjs/,
    );
  });

  it('pack.mjs reports its usage', () => {
    const result = run('pack.mjs');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Usage: node scripts\/release\/pack.mjs/);
  });

  it('dist-tag.mjs prints the dist-tag', () => {
    const view = JSON.stringify({
      versions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1'],
      'dist-tags': { latest: '1.0.0-alpha.1' },
    });
    const result = run('dist-tag.mjs', ['1.0.0-alpha.2'], view);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'latest\n');
  });
});
