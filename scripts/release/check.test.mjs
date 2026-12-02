import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluate, readRegistry } from './check.mjs';

const commit = '86c78716d3bd6d0e3c2f5c6f9ad7d0f4f0c0a8b1';
const facts = {
  tag: '1.0.0-alpha.2',
  dryRun: false,
  packageName: '@bluedynamics/plone-glossary',
  repositoryUrl: 'git+https://github.com/bluedynamics/plone-glossary.git',
  packageVersion: '1.0.0-alpha.2',
  rootVersion: '1.0.0-alpha.2',
  headCommit: commit,
  tagCommit: commit,
  onMain: true,
  publishedVersions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1'],
  distTags: { latest: '1.0.0-alpha.0', alpha: '1.0.0-alpha.1' },
  publishedIntegrity: undefined,
};
const afterFinal = {
  publishedVersions: [
    ...facts.publishedVersions,
    '1.0.0',
    '1.1.0',
    '1.2.0-rc.0',
  ],
  distTags: { latest: '1.1.0', rc: '1.2.0-rc.0' },
};
const version = (tag) => ({ tag, packageVersion: tag, rootVersion: tag });

describe('evaluate', () => {
  it('passes a new tag on main whose version matches', () => {
    const result = evaluate(facts);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.outputs, {
      version: '1.0.0-alpha.2',
      'dist-tag': 'latest',
      published: 'false',
      'published-integrity': '',
      'published-tarball': '',
    });
  });

  it('fails a tag that is not a version', () => {
    const result = evaluate({ ...facts, tag: 'v1.0.0-alpha.2' });
    assert.match(result.errors.join('\n'), /not a version/);
    assert.deepEqual(result.outputs, {});
  });

  it('fails when the tag does not exist', () => {
    const result = evaluate({ ...facts, tagCommit: null });
    assert.match(result.errors.join('\n'), /no tag 1\.0\.0-alpha\.2/);
  });

  it('fails when the checkout is not at the tag', () => {
    const result = evaluate({ ...facts, headCommit: 'f'.repeat(40) });
    assert.match(result.errors.join('\n'), /not at the tag/);
  });

  it('fails when the package has another version than the tag', () => {
    const result = evaluate({ ...facts, packageVersion: '1.0.0-alpha.1' });
    assert.match(
      result.errors.join('\n'),
      /packages\/plone-glossary\/package\.json has the version 1\.0\.0-alpha\.1/,
    );
  });

  it('fails when the root package.json has another version than the tag', () => {
    const result = evaluate({ ...facts, rootVersion: '1.0.0-alpha.1' });
    assert.match(
      result.errors.join('\n'),
      /root package\.json has the version 1\.0\.0-alpha\.1/,
    );
  });

  it('fails when the package has another name', () => {
    const result = evaluate({ ...facts, packageName: '@bluedynamics/other' });
    assert.match(result.errors.join('\n'), /names @bluedynamics\/other/);
  });

  it('fails when repository.url is not this repository', () => {
    const result = evaluate({
      ...facts,
      repositoryUrl: 'git+https://github.com/someone/plone-glossary.git',
    });
    assert.match(result.errors.join('\n'), /repository\.url/);
  });

  it('fails when the tagged commit is not on main', () => {
    const result = evaluate({ ...facts, onMain: false });
    assert.match(result.errors.join('\n'), /not on main/);
  });

  it('fails when it cannot tell whether the commit is on main', () => {
    const result = evaluate({
      ...facts,
      onMain: null,
      onMainError: 'Not a valid object name origin/main',
    });
    assert.match(result.errors.join('\n'), /Cannot tell.*origin\/main/);
  });

  it('fails when the version is on the registry already', () => {
    const result = evaluate({ ...facts, tag: '1.0.0-alpha.1' });
    assert.match(result.errors.join('\n'), /on the registry already/);
  });

  it('only warns in a dry run when the version is on the registry', () => {
    const result = evaluate({
      ...facts,
      tag: '1.0.0-alpha.1',
      packageVersion: '1.0.0-alpha.1',
      rootVersion: '1.0.0-alpha.1',
      dryRun: true,
      publishedIntegrity: 'sha512-abc',
      publishedTarball: 'https://registry.example/a.tgz',
    });
    assert.deepEqual(result.errors, []);
    assert.match(result.warnings.join('\n'), /a run that stages would stop/);
    assert.equal(result.outputs.published, 'true');
    assert.equal(result.outputs['published-integrity'], 'sha512-abc');
    assert.equal(
      result.outputs['published-tarball'],
      'https://registry.example/a.tgz',
    );
  });

  it('fails a dry run for every other reason as a real run does', () => {
    const result = evaluate({ ...facts, dryRun: true, onMain: false });
    assert.match(result.errors.join('\n'), /not on main/);
  });

  it('gives a beta after a final version its prerelease name', () => {
    const result = evaluate({
      ...facts,
      tag: '1.1.0-beta.0',
      packageVersion: '1.1.0-beta.0',
      rootVersion: '1.1.0-beta.0',
      publishedVersions: [...facts.publishedVersions, '1.0.0'],
    });
    assert.equal(result.outputs['dist-tag'], 'beta');
  });

  it('fails when the dist-tag cannot be computed', () => {
    const result = evaluate({
      ...facts,
      tag: '1.0.0-dev.0',
      packageVersion: '1.0.0-dev.0',
      rootVersion: '1.0.0-dev.0',
    });
    assert.match(result.errors.join('\n'), /alpha, beta, or rc/);
  });

  it('fails a final version that would move latest backwards', () => {
    const result = evaluate({ ...facts, ...afterFinal, ...version('1.0.5') });
    assert.match(
      result.errors.join('\n'),
      /1\.0\.5 would move the dist-tag latest back from 1\.1\.0/,
    );
  });

  it('fails a prerelease that would move its dist-tag backwards', () => {
    const result = evaluate({
      ...facts,
      ...afterFinal,
      ...version('1.0.6-rc.0'),
    });
    assert.match(result.errors.join('\n'), /back from 1\.2\.0-rc\.0/);
  });

  it('passes a version that moves its dist-tag forward', () => {
    const result = evaluate({
      ...facts,
      ...afterFinal,
      ...version('1.2.0-rc.1'),
    });
    assert.deepEqual(result.errors, []);
    assert.equal(result.outputs['dist-tag'], 'rc');
  });

  it('passes the version that its dist-tag points to already', () => {
    const result = evaluate({
      ...facts,
      ...version('1.0.0-alpha.1'),
      distTags: { latest: '1.0.0-alpha.1' },
      dryRun: true,
    });
    assert.deepEqual(result.errors, []);
    assert.equal(result.warnings.length, 1);
  });

  it('only warns in a dry run of a published version that is behind', () => {
    const result = evaluate({
      ...facts,
      ...version('1.0.0-alpha.0'),
      distTags: { latest: '1.0.0-alpha.1' },
      dryRun: true,
    });
    assert.deepEqual(result.errors, []);
    assert.match(result.warnings.join('\n'), /back from 1\.0\.0-alpha\.1/);
  });

  it('fails a dry run of an unpublished version that would move backwards', () => {
    // A dry run reports what a real run would do; the warning is only for a
    // version that is published already.
    const result = evaluate({
      ...facts,
      ...afterFinal,
      ...version('1.0.5'),
      dryRun: true,
    });
    assert.match(result.errors.join('\n'), /back from 1\.1\.0/);
    assert.deepEqual(result.warnings, []);
  });

  it('stops when the dist-tag on the registry is not a version', () => {
    assert.throws(
      () => evaluate({ ...facts, distTags: { latest: 'banana' } }),
      /banana is not a version/,
    );
  });

  it('reports all failures at once', () => {
    const result = evaluate({
      ...facts,
      packageVersion: '1.0.0-alpha.1',
      onMain: false,
    });
    assert.equal(result.errors.length, 2);
  });
});

describe('readRegistry', () => {
  const answer =
    (status, body = {}) =>
    async () => ({
      status,
      ok: status >= 200 && status < 300,
      json: async () => body,
    });

  it('reads the versions and the integrity of a published version', async () => {
    const facts = await readRegistry(
      '@bluedynamics/plone-glossary',
      '1.0.0-alpha.1',
      answer(200, {
        'dist-tags': { latest: '1.0.0-alpha.1' },
        versions: {
          '1.0.0-alpha.0': { dist: { integrity: 'sha512-a' } },
          '1.0.0-alpha.1': {
            dist: { integrity: 'sha512-b', tarball: 'https://r.example/b.tgz' },
          },
        },
      }),
    );
    assert.deepEqual(facts.publishedVersions, [
      '1.0.0-alpha.0',
      '1.0.0-alpha.1',
    ]);
    assert.deepEqual(facts.distTags, { latest: '1.0.0-alpha.1' });
    assert.equal(facts.publishedIntegrity, 'sha512-b');
    assert.equal(facts.publishedTarball, 'https://r.example/b.tgz');
  });

  it('fails when the registry does not know the package', async () => {
    await assert.rejects(
      readRegistry('@bluedynamics/plone-glossary', '1.0.0', answer(404)),
      /does not know @bluedynamics\/plone-glossary/,
    );
  });

  it('fails on any other answer that is not a success', async () => {
    await assert.rejects(
      readRegistry('@bluedynamics/plone-glossary', '1.0.0', answer(503)),
      /answered 503/,
    );
  });
});
