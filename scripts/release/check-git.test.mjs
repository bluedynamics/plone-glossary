import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { readGit } from './check.mjs';

// A repository with git's own defaults, so the user's configuration (signed
// commits, another default branch) does not change the fixture.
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
  execFileSync('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });

function commit(repository, name) {
  writeFileSync(join(repository, name), `${name}\n`);
  git(repository, 'add', name);
  git(repository, 'commit', '--quiet', '-m', name);
}

describe('readGit', () => {
  let root;
  let clone;

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'release-check-'));
    const origin = join(root, 'origin');
    git(root, 'init', '--quiet', '--initial-branch=main', origin);
    commit(origin, 'one');
    git(origin, 'tag', '1.0.0');
    git(origin, 'switch', '--quiet', '--create', 'side');
    commit(origin, 'two');
    git(origin, 'tag', '1.0.1');
    // A tag with the short name of the remote branch, on the side commit.
    git(origin, 'tag', 'origin/main');
    git(origin, 'switch', '--quiet', 'main');
    // Branches as refs/remotes/origin/*, and all tags, as actions/checkout
    // fetches them with fetch-depth 0.
    clone = join(root, 'clone');
    git(root, 'clone', '--quiet', origin, clone);
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('finds a tagged commit on main', () => {
    git(clone, 'checkout', '--quiet', '--detach', 'refs/tags/1.0.0');
    const facts = readGit('1.0.0', clone);
    assert.equal(facts.onMain, true);
    assert.equal(facts.headCommit, facts.tagCommit);
  });

  it('is not fooled by a tag named origin/main', () => {
    git(clone, 'checkout', '--quiet', '--detach', 'refs/tags/1.0.1');
    assert.equal(readGit('1.0.1', clone).onMain, false);
  });

  it('reports a tag that does not exist', () => {
    const facts = readGit('9.9.9', clone);
    assert.equal(facts.tagCommit, null);
    assert.equal(facts.onMain, undefined);
  });
});
