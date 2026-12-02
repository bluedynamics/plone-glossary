import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluate } from './check.mjs';

const commit = '86c78716d3bd6d0e3c2f5c6f9ad7d0f4f0c0a8b1';
const facts = {
  tag: '1.0.0-alpha.2',
  dryRun: false,
  packageName: '@bluedynamics/plone-glossary',
  packageVersion: '1.0.0-alpha.2',
  rootVersion: '1.0.0-alpha.2',
  headCommit: commit,
  tagCommit: commit,
  onMain: true,
  publishedVersions: ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1'],
  publishedIntegrity: undefined,
};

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
    });
    assert.deepEqual(result.errors, []);
    assert.match(result.warnings.join('\n'), /a run that stages would stop/);
    assert.equal(result.outputs.published, 'true');
    assert.equal(result.outputs['published-integrity'], 'sha512-abc');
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

  it('reports all failures at once', () => {
    const result = evaluate({
      ...facts,
      packageVersion: '1.0.0-alpha.1',
      onMain: false,
    });
    assert.equal(result.errors.length, 2);
  });
});
