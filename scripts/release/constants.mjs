// Fixed facts of the release, from the commit of the workflow that runs the
// scripts, not from the tag that is released.

export const PACKAGE_NAME = '@bluedynamics/plone-glossary';
export const PACKAGE_DIR = 'packages/plone-glossary';
export const GITHUB_REPOSITORY = 'bluedynamics/plone-glossary';
// npm's trusted publishing requires that repository.url matches the
// repository exactly.
export const REPOSITORY_URL =
  'git+https://github.com/bluedynamics/plone-glossary.git';
// The tarball's manifest may steer npm only to public access: npm takes
// every other key of publishConfig, such as tag or registry, as an option.
export const PUBLISH_CONFIG = { access: 'public' };
export const REGISTRY = 'https://registry.npmjs.org/';

// Fully qualified: git reads a short name such as origin/main as a tag first,
// so a tag named origin/main would stand in for the branch.
export const MAIN_REF = 'refs/remotes/origin/main';
