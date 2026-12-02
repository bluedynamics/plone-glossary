import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  backwardsMessage,
  compareVersions,
  distTag,
  isFinal,
  parseRegistryView,
} from './dist-tag.mjs';

// What the registry listed for the package after 1.0.0-alpha.1: the stub
// version it created when the package was first staged, and two alphas.
const beforeFinal = ['0.0.0-stage', '1.0.0-alpha.0', '1.0.0-alpha.1'];
const afterFinal = [...beforeFinal, '1.0.0-rc.0', '1.0.0'];

describe('distTag', () => {
  it('gives the first alpha of a new package latest', () => {
    assert.equal(distTag('1.0.0-alpha.0', []), 'latest');
  });

  it('gives the first alpha latest next to the stub version', () => {
    assert.equal(distTag('1.0.0-alpha.0', ['0.0.0-stage']), 'latest');
  });

  it('gives a later alpha latest while there is no final version', () => {
    assert.equal(distTag('1.0.0-alpha.2', beforeFinal), 'latest');
  });

  it('gives a release candidate latest while there is no final version', () => {
    assert.equal(distTag('1.0.0-rc.0', beforeFinal), 'latest');
  });

  it('gives 1.0.0 latest', () => {
    assert.equal(distTag('1.0.0', beforeFinal), 'latest');
  });

  it('gives 1.0.1 latest', () => {
    assert.equal(distTag('1.0.1', afterFinal), 'latest');
  });

  it('gives a beta after 1.0.0 its prerelease name', () => {
    assert.equal(distTag('1.1.0-beta.0', afterFinal), 'beta');
  });

  it('gives an alpha and a release candidate after 1.0.0 their names', () => {
    assert.equal(distTag('2.0.0-alpha.0', afterFinal), 'alpha');
    assert.equal(distTag('1.1.0-rc.1', afterFinal), 'rc');
  });

  it('finds a final version anywhere in the list', () => {
    assert.equal(distTag('1.2.0-beta.0', ['1.0.0', '1.1.0-beta.0']), 'beta');
    assert.equal(distTag('1.2.0-beta.0', ['1.1.0-beta.0', '1.0.0']), 'beta');
  });

  it('accepts a prerelease name without a number', () => {
    assert.equal(distTag('1.1.0-beta', afterFinal), 'beta');
  });

  it('refuses a version that is not a version', () => {
    assert.throws(() => distTag('v1.0.0', []), /not a version/);
    assert.throws(() => distTag('1.0', []), /not a version/);
    assert.throws(() => distTag('1.0.0+build.1', []), /not a version/);
  });

  it('refuses a prerelease name other than alpha, beta, or rc', () => {
    assert.throws(() => distTag('1.0.0-dev.0', []), /alpha, beta, or rc/);
    assert.throws(() => distTag('1.0.0-0', []), /alpha, beta, or rc/);
  });

  it('refuses a prerelease name in another case', () => {
    assert.throws(() => distTag('1.0.0-Alpha.1', []), /alpha, beta, or rc/);
    assert.throws(() => distTag('1.0.0-RC.1', []), /alpha, beta, or rc/);
  });

  it('refuses leading zeros, which Semantic Versioning forbids', () => {
    assert.throws(() => distTag('01.0.0', []), /not a version/);
    assert.throws(() => distTag('1.00.0', []), /not a version/);
    assert.throws(() => distTag('1.0.0-alpha.01', []), /not a version/);
  });

  it('refuses a version in the list that is not a version', () => {
    assert.throws(
      () => distTag('1.1.0-beta.0', ['1.0.0', 'latest']),
      /registry/,
    );
  });
});

describe('compareVersions', () => {
  it('orders versions by the precedence of Semantic Versioning', () => {
    // The example of the specification, then the numbers.
    const ordered = [
      '1.0.0-alpha',
      '1.0.0-alpha.1',
      '1.0.0-alpha.beta',
      '1.0.0-beta',
      '1.0.0-beta.2',
      '1.0.0-beta.11',
      '1.0.0-rc.1',
      '1.0.0',
      '1.0.1',
      '1.1.0-alpha.0',
      '1.1.0',
      '1.9.0',
      '1.10.0',
      '2.0.0',
    ];
    for (let index = 1; index < ordered.length; index += 1) {
      const lower = ordered[index - 1];
      const higher = ordered[index];
      assert.equal(compareVersions(lower, higher), -1, `${lower} < ${higher}`);
      assert.equal(compareVersions(higher, lower), 1, `${higher} > ${lower}`);
    }
  });

  it('finds two equal versions equal', () => {
    assert.equal(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.2'), 0);
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  });

  it('refuses a string that is not a version', () => {
    assert.throws(() => compareVersions('1.0.0', 'latest'), /not a version/);
  });
});

describe('isFinal', () => {
  it('counts a version without a prerelease part as final', () => {
    assert.equal(isFinal('1.0.0'), true);
  });

  it('does not count the stub version 0.0.0-stage as final', () => {
    assert.equal(isFinal('0.0.0-stage'), false);
  });

  it('does not count a prerelease as final', () => {
    assert.equal(isFinal('1.0.0-alpha.1'), false);
  });
});

describe('parseRegistryView', () => {
  it('reads the versions and dist-tags that npm view prints together', () => {
    const view = {
      versions: ['1.0.0', '1.1.0'],
      'dist-tags': { latest: '1.1.0' },
    };
    assert.deepEqual(parseRegistryView(JSON.stringify(view)), {
      versions: ['1.0.0', '1.1.0'],
      distTags: { latest: '1.1.0' },
    });
  });

  it('reads the single string that npm view prints for one version', () => {
    const view = { versions: '0.0.0-stage', 'dist-tags': {} };
    assert.deepEqual(parseRegistryView(JSON.stringify(view)).versions, [
      '0.0.0-stage',
    ]);
  });

  it('refuses the versions without the dist-tags, and anything else', () => {
    for (const input of [
      '["1.0.0-alpha.0", "1.0.0"]',
      '"0.0.0-stage"',
      ' \n',
      '{"versions": ["1.0.0"]}',
      '{"error": {}}',
      '[1]',
    ]) {
      assert.throws(
        () => parseRegistryView(input),
        /npm view <package> versions dist-tags --json/,
        input,
      );
    }
  });
});

describe('backwardsMessage', () => {
  it('names the dist-tag of the line for a version that would move back', () => {
    assert.match(
      backwardsMessage('1.0.5', 'latest', { latest: '1.1.0' }),
      /1\.0\.5 would move the dist-tag latest back from 1\.1\.0.*latest-1\.0/,
    );
    assert.match(
      backwardsMessage('1.0.6-rc.0', 'rc', { rc: '1.2.0-rc.0' }),
      /rc-1\.0/,
    );
  });

  it('says nothing for a version that moves its dist-tag forward or keeps it', () => {
    assert.equal(
      backwardsMessage('1.2.0', 'latest', { latest: '1.1.0' }),
      null,
    );
    assert.equal(
      backwardsMessage('1.1.0', 'latest', { latest: '1.1.0' }),
      null,
    );
    assert.equal(backwardsMessage('1.0.0', 'latest', {}), null);
  });
});

describe('the command line', () => {
  const script = fileURLToPath(new URL('./dist-tag.mjs', import.meta.url));
  const run = (version, input) =>
    execFileSync(process.execPath, [script, version], {
      input,
      encoding: 'utf8',
    });

  const view = (versions, distTags) =>
    JSON.stringify({ versions, 'dist-tags': distTags });

  it('prints the dist-tag for the versions and dist-tags on standard input', () => {
    assert.equal(
      run('1.0.0-alpha.2', view(beforeFinal, { latest: '1.0.0-alpha.1' })),
      'latest\n',
    );
    assert.equal(
      run('1.1.0-beta.0', view(afterFinal, { latest: '1.0.0' })),
      'beta\n',
    );
  });

  it('refuses the versions alone with its usage', () => {
    assert.throws(
      () =>
        execFileSync(process.execPath, [script, '1.0.5'], {
          input: JSON.stringify([...afterFinal, '1.1.0']),
          stdio: 'pipe',
        }),
      (error) =>
        error.status === 1 &&
        /versions dist-tags --json \| node scripts\/release\/dist-tag\.mjs/.test(
          String(error.stderr),
        ),
    );
  });

  it('refuses a backport and names its dist-tag', () => {
    const view = {
      versions: [...afterFinal, '1.1.0'],
      'dist-tags': { latest: '1.1.0' },
    };
    assert.throws(
      () =>
        execFileSync(process.execPath, [script, '1.0.5'], {
          input: JSON.stringify(view),
          stdio: 'pipe',
        }),
      (error) => error.status === 1 && /latest-1\.0/.test(String(error.stderr)),
    );
    assert.equal(run('1.1.1', JSON.stringify(view)), 'latest\n');
  });

  it('fails with a message for a prerelease name it does not know', () => {
    assert.throws(
      () =>
        execFileSync(process.execPath, [script, '1.0.0-dev.0'], {
          input: view([], {}),
          stdio: 'pipe',
        }),
      (error) =>
        error.status === 1 && /alpha, beta, or rc/.test(String(error.stderr)),
    );
  });
});
