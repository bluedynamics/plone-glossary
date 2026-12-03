import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gitIn, treeProblems } from './check-tree.mjs';

const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
const script = fileURLToPath(new URL('./check-tree.mjs', import.meta.url));
const PACKAGE = 'packages/plone-glossary';

describe('check-tree', () => {
  let root;
  let count = 0;
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'check-tree-test-'));
  });
  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** A repository with regular files, after `change`, committed. */
  function repository(change = () => {}) {
    count += 1;
    const dir = join(root, `repository-${count}`);
    mkdirSync(join(dir, PACKAGE, 'src'), { recursive: true });
    writeFileSync(join(dir, 'README.md'), 'The readme.\n');
    writeFileSync(join(dir, PACKAGE, 'src', 'index.js'), 'export default 1;\n');
    writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
    git(root, 'init', '--quiet', dir);
    change(dir);
    git(dir, 'add', '--all');
    git(dir, 'commit', '--quiet', '-m', 'A tree');
    return dir;
  }
  const problems = (dir, folders = [PACKAGE]) =>
    treeProblems({ dir, git: gitIn(dir), folders });

  it('passes regular files and folders, and an install in node_modules', async () => {
    const dir = repository();
    mkdirSync(join(dir, PACKAGE, 'node_modules', '.bin'), { recursive: true });
    symlinkSync(
      '/usr/bin/env',
      join(dir, PACKAGE, 'node_modules', '.bin', 'x'),
    );
    assert.deepEqual(await problems(dir), []);
  });

  it("refuses a symbolic link and a submodule in git's tree", async () => {
    const dir = repository((work) => {
      symlinkSync('scripts/pin.js', join(work, 'mrs.developer.json'));
      git(work, 'add', '--all');
      git(
        work,
        'update-index',
        '--add',
        '--cacheinfo',
        `160000,${'a'.repeat(40)},core`,
      );
      mkdirSync(join(work, 'core'));
    });
    assert.deepEqual(await problems(dir), [
      'core is a submodule in the tree.',
      'mrs.developer.json is a symbolic link in the tree.',
    ]);
  });

  it('refuses a link in the working tree for a tracked file or folder, and in the package folder', async () => {
    const dir = repository();
    unlinkSync(join(dir, 'README.md'));
    symlinkSync('/etc/hostname', join(dir, 'README.md'));
    rmSync(join(dir, PACKAGE, 'src'), { recursive: true });
    symlinkSync('/etc', join(dir, PACKAGE, 'src'));
    symlinkSync('/etc', join(dir, PACKAGE, 'untracked'));
    assert.deepEqual(await problems(dir), [
      'README.md is not a regular file in the working tree.',
      'packages/plone-glossary/src is not a regular folder in the working tree.',
      'packages/plone-glossary/src is not a regular file or folder.',
      'packages/plone-glossary/untracked is not a regular file or folder.',
    ]);
  });

  it('walks no folder for core/', async () => {
    const dir = repository();
    symlinkSync('/etc', join(dir, PACKAGE, 'untracked'));
    assert.deepEqual(await problems(dir, []), []);
  });

  it('names a folder that is no repository', async () => {
    const dir = join(root, 'no-repository');
    mkdirSync(dir);
    const [problem] = await problems(dir);
    assert.match(problem, /^git cannot list the tree in /);
  });

  it('says on the command line that the tree is regular, or why not', () => {
    const plain = repository();
    let answer = spawnSync(process.execPath, [script], {
      cwd: plain,
      encoding: 'utf8',
      env,
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.match(answer.stdout, /holds regular files and folders only\./);
    const linked = repository((work) =>
      symlinkSync('scripts/pin.js', join(work, 'mrs.developer.json')),
    );
    answer = spawnSync(process.execPath, [script], {
      cwd: linked,
      encoding: 'utf8',
      env,
    });
    assert.equal(answer.status, 1);
    assert.equal(answer.stdout, '');
    assert.match(
      answer.stderr,
      /^error: mrs\.developer\.json is a symbolic link in the tree\.$/m,
    );
    answer = spawnSync(process.execPath, [script, 'a', 'b'], {
      cwd: plain,
      encoding: 'utf8',
      env,
    });
    assert.equal(answer.status, 1);
    assert.match(
      answer.stderr,
      /Usage: node scripts\/release\/check-tree\.mjs/,
    );
  });
});
