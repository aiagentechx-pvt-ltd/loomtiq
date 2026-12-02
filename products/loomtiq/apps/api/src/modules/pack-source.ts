import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { StockStateLabel } from '@loomtiq/contracts';
import { stockStatesPackSchema, type StockStateRule } from '@loomtiq/inventory';

const APPAREL_PACK_PATH = join('packs', 'industry', 'apparel');

/**
 * Walks up from `start` to the first folder holding `packs/industry/apparel`.
 * The source (`src/modules`) and the bundle (`dist`) sit at different depths,
 * so a fixed number of `..` finds the pack in only one of them.
 */
function findApparelPackRoot(start: string): string {
  let dir = start;
  for (;;) {
    const candidate = join(dir, APPAREL_PACK_PATH);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`No ${APPAREL_PACK_PATH} folder above ${start}.`);
    }
    dir = parent;
  }
}

/** Default apparel pack root (repo `packs/industry/apparel`). Tests may override. */
export const DEFAULT_APPAREL_PACK_ROOT = findApparelPackRoot(__dirname);

export interface ResolvedStockStates {
  readonly labels: readonly StockStateLabel[];
  readonly rules: readonly StockStateRule[];
}

/**
 * Reads the apparel stock-states pack and resolves message keys to English text once.
 * Inventory never opens pack files; the host does (Q10).
 */
export function loadApparelStockStates(
  packRoot: string = DEFAULT_APPAREL_PACK_ROOT,
): ResolvedStockStates {
  const raw = JSON.parse(
    readFileSync(join(packRoot, 'inventory', 'stock-states.json'), 'utf8'),
  ) as unknown;
  const pack = stockStatesPackSchema.parse(raw);
  const messages = JSON.parse(readFileSync(join(packRoot, 'i18n', 'en.json'), 'utf8')) as Record<
    string,
    string
  >;
  return {
    labels: pack.labels.map((label) => {
      const text = messages[label.messageKey];
      if (text === undefined) {
        throw new Error(`Missing English text for stock-state key ${label.messageKey}.`);
      }
      return {
        key: label.key,
        label: text,
        tone: label.tone,
        order: label.order,
      };
    }),
    rules: pack.rules,
  };
}
