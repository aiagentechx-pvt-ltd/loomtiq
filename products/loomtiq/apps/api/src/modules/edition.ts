import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The two kinds of pack folder under `packs`. */
type PackKind = 'industry' | 'country';

/**
 * Walks up from this file to the first folder holding `packs/<kind>/<id>`.
 * The source (`src/modules`) and the bundle (`dist`) sit at different depths,
 * so a fixed number of `..` finds the pack in only one of them.
 */
function findPackRoot(kind: PackKind, id: string): string {
  const packPath = join('packs', kind, id);
  let dir = __dirname;
  for (;;) {
    const candidate = join(dir, packPath);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`No ${packPath} folder above ${__dirname}.`);
    }
    dir = parent;
  }
}

/** What a deployment runs (ADR-0035): one industry's template, by its pack folder's name and place. */
export interface Edition {
  readonly industry: { readonly id: string; readonly root: string };
}

/** The edition when the host gives none (ADR-0035 D6). Tests may pass their own. */
export const DEFAULT_EDITION: Edition = {
  industry: { id: 'apparel', root: findPackRoot('industry', 'apparel') },
};
