import type { StockStateLabel } from '@loomtiq/contracts';
import { stockStatesPackSchema, type StockStateRule } from '@loomtiq/inventory';

/** Default apparel pack root (repo `packs/industry/apparel`). Tests may override. */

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
