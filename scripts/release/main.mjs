// Whether a module is the script that Node was started with.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Whether the module of `url`, its `import.meta.url`, is the script that
 * Node was started with. Node runs a script under its real path, while the
 * path it was given may run through a symlink, so both are compared as real
 * paths: a check started through a symlinked path must not silently do
 * nothing. `import.meta.main` would say the same, but Node 24 has it only
 * from 24.2 on, and without it the check would do nothing again.
 */
export function isMain(url) {
  return (
    !!process.argv[1] &&
    realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url))
  );
}
