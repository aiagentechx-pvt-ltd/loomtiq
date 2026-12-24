import type { StockStateLabel, StockSummary } from '@loomtiq/contracts';
import { stateTilesOf, type StateTile } from './state-tiles';

const TENTHS_PER_WHOLE = 1000;
const TENTHS_PER_PERCENT = 10;

/** One state's part of all stock lines. */
export interface StateShare extends Pick<StateTile, 'stateKey' | 'label' | 'tone'> {
  /** In percent, rounded down to a tenth, so that the parts never sum over 100. */
  length: number;
  /** The number shown, in percent and rounded to a tenth, such as "5.4" and "62". */
  shownPercent: string;
}

/**
 * The states by their share of stock lines, the largest first. Lines are counted because quantities
 * in different units cannot be added (rule 3).
 */
export function stateSharesOf(
  summary: StockSummary,
  labels: readonly StockStateLabel[],
): StateShare[] {
  const linesByState = new Map<string, number>();
  for (const { stateKey, stockLineCount } of summary.rows) {
    linesByState.set(stateKey, (linesByState.get(stateKey) ?? 0) + stockLineCount);
  }
  const allLines = [...linesByState.values()].reduce((total, lines) => total + lines, 0);
  return stateTilesOf(summary, labels)
    .map(({ stateKey, label, tone }) => ({
      stateKey,
      label,
      tone,
      lines: linesByState.get(stateKey) ?? 0,
    }))
    .filter(({ lines }) => lines > 0)
    .sort((first, second) => second.lines - first.lines)
    .map(({ lines, ...state }) => {
      const tenths = (lines * TENTHS_PER_WHOLE) / allLines;
      return {
        ...state,
        length: Math.floor(tenths) / TENTHS_PER_PERCENT,
        shownPercent: String(Math.round(tenths) / TENTHS_PER_PERCENT),
      };
    });
}
