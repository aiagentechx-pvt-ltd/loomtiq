import type { Quantity, StockStateLabel, StockSummary } from '@loomtiq/contracts';

export interface StateTile {
  stateKey: string;
  /** The pack's word for the state, or the key when the pack has none. */
  label: string;
  tone?: StockStateLabel['tone'];
  /** One per unit, in the order the summary gave them. Never empty. */
  quantities: readonly [Quantity, ...Quantity[]];
}

function quantitiesByState(summary: StockSummary): Map<string, [Quantity, ...Quantity[]]> {
  const byState = new Map<string, [Quantity, ...Quantity[]]>();
  for (const { stateKey, quantity } of summary.rows) {
    const known = byState.get(stateKey);
    if (known) {
      known.push(quantity);
    } else {
      byState.set(stateKey, [quantity]);
    }
  }
  return byState;
}

/** Labelled states in the labels' order, then states the pack has no label for. A state with no stock has no tile. */
export function stateTilesOf(
  summary: StockSummary,
  labels: readonly StockStateLabel[],
): StateTile[] {
  const byState = quantitiesByState(summary);
  const labelled = [...labels]
    .sort((first, second) => first.order - second.order)
    .flatMap(({ key, label, tone }) => {
      const quantities = byState.get(key);
      return quantities ? [{ stateKey: key, label, tone, quantities }] : [];
    });
  const labelledKeys = new Set(labels.map((label) => label.key));
  const unlabelled = [...byState]
    .filter(([stateKey]) => !labelledKeys.has(stateKey))
    .map(([stateKey, quantities]) => ({ stateKey, label: stateKey, quantities }));
  return [...labelled, ...unlabelled];
}
