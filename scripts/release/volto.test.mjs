import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { VOLTO_URL, readVoltoTag } from './volto.mjs';

const script = fileURLToPath(new URL('./volto.mjs', import.meta.url));

describe('volto', () => {
  let root;
  let count = 0;
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'volto-test-'));
  });
  after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const checkout = (content) => {
    count += 1;
    const dir = mkdtempSync(join(root, `checkout-${count}-`));
    if (content !== undefined) {
      writeFileSync(
        join(dir, 'mrs.developer.json'),
        typeof content === 'string' ? content : JSON.stringify(content),
      );
    }
    return dir;
  };

  it("fetches from Volto's own repository", () => {
    assert.equal(VOLTO_URL, 'https://github.com/plone/volto.git');
  });

  it("reads the tag of a regular JSON file that names Volto's repository", () => {
    const dir = checkout({
      core: {
        url: 'git@github.com:plone/volto.git',
        https: VOLTO_URL,
        tag: '19.8.2',
      },
    });
    assert.equal(readVoltoTag(dir), '19.8.2');
    assert.equal(
      readVoltoTag(
        checkout({ core: { https: VOLTO_URL, tag: '19.0.0-alpha.12' } }),
      ),
      '19.0.0-alpha.12',
    );
  });

  it('runs nothing of a link to JavaScript, and refuses it', () => {
    const dir = checkout();
    const marker = join(dir, 'ran');
    writeFileSync(
      join(dir, 'pin.js'),
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\nmodule.exports = { core: { https: '${VOLTO_URL}', tag: '19.8.2' } };\n`,
    );
    symlinkSync('pin.js', join(dir, 'mrs.developer.json'));
    assert.throws(
      () => readVoltoTag(dir),
      /mrs\.developer\.json in the root of the checkout is missing or not a regular file\./,
    );
    assert.equal(existsSync(marker), false);
  });

  const refused = {
    'a missing file': [undefined, /is missing or not a regular file/],
    'no JSON': ['module.exports = {}', /mrs\.developer\.json is not JSON\./],
    'another address': [
      { core: { https: 'https://example.com/volto.git', tag: '19.8.2' } },
      /names Volto at "https:\/\/example\.com\/volto\.git"; a release fetches Volto only from https:\/\/github\.com\/plone\/volto\.git\./,
    ],
    'no core': [{}, /names Volto at undefined/],
    'a branch as tag': [
      { core: { https: VOLTO_URL, tag: 'main' } },
      /pins Volto at "main", which is not a version such as 19\.8\.2\./,
    ],
    'an option as tag': [
      { core: { https: VOLTO_URL, tag: '--upload-pack=touch x' } },
      /which is not a version/,
    ],
    'a tag with a prefix': [
      { core: { https: VOLTO_URL, tag: 'v19.8.2' } },
      /which is not a version/,
    ],
    'no tag': [{ core: { https: VOLTO_URL } }, /pins Volto at undefined/],
  };
  for (const [what, [content, message]] of Object.entries(refused)) {
    it(`refuses ${what}`, () => {
      assert.throws(() => readVoltoTag(checkout(content)), message);
    });
  }

  it('prints the tag on the command line, and an error to stderr alone', () => {
    let answer = spawnSync(process.execPath, [script], {
      cwd: checkout({ core: { https: VOLTO_URL, tag: '19.8.2' } }),
      encoding: 'utf8',
    });
    assert.equal(answer.status, 0, answer.stderr);
    assert.equal(answer.stdout, '19.8.2\n');
    answer = spawnSync(process.execPath, [script], {
      cwd: checkout({ core: { https: VOLTO_URL, tag: 'main' } }),
      encoding: 'utf8',
    });
    assert.equal(answer.status, 1);
    assert.equal(answer.stdout, '');
    assert.match(
      answer.stderr,
      /^error: mrs\.developer\.json pins Volto at "main"/,
    );
  });
});
