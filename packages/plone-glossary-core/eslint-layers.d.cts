// The types of eslint-layers.cjs for the tests of the repository.
import type { Linter } from 'eslint';

export function coreLayerOverrides(prefix: string): Linter.ConfigOverride[];
