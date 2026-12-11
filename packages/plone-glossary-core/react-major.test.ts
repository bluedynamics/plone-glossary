// @vitest-environment node
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

// The core's tests run in two apps of the repository, volto/ with React 18
// and aurora/ with React 19, each with its own installation. A test run that
// finds another React than the app's, such as the one of a folder above, would
// pass or fail for the wrong reason, so this test names the React it found.
const REACT_MAJOR_OF_APP: Record<string, string> = {
  volto: '18',
  aurora: '19',
};

const repositoryRoot = path.resolve(__dirname, '../..');
const requireFromCore = createRequire(import.meta.url);

/** The real path of the package.json of the module `name`, as the core resolves it. */
const where = (name: string) =>
  fs.realpathSync(requireFromCore.resolve(`${name}/package.json`));

/** The app below whose folder `file` lies, or undefined. */
const appOf = (file: string) =>
  Object.keys(REACT_MAJOR_OF_APP).find((app) =>
    file.startsWith(path.join(repositoryRoot, app) + path.sep),
  );

const versionOf = (name: string) =>
  JSON.parse(fs.readFileSync(where(name), 'utf8')).version as string;

describe('the React that the core resolves', () => {
  const reactPath = where('react');
  const app = appOf(reactPath);

  it('lies in the installation of an app of the repository', () => {
    expect(
      app,
      `react resolves to ${reactPath}, which lies below none of ${Object.keys(
        REACT_MAJOR_OF_APP,
      )
        .map((name) => path.join(repositoryRoot, name))
        .join(', ')}`,
    ).toBeDefined();
  });

  it("has the major version of that app's React", () => {
    const version = versionOf('react');
    const expected = REACT_MAJOR_OF_APP[app ?? ''];
    expect(
      version.split('.')[0],
      `react ${version} at ${reactPath}, the ${app} app needs React ${expected}`,
    ).toBe(expected);
  });

  it('comes with a react-dom of the same version', () => {
    expect(versionOf('react-dom')).toBe(versionOf('react'));
  });
});
