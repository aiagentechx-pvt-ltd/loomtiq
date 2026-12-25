import type { WorklistRow } from '@loomtiq/contracts';

/** More codes than this would push the quantity off a card. */
const LOTS_NAMED_MAX = 3;

/** The request's lot; for a request of several, their codes, with how many more there are: "L-1, L-2, L-3 +4". */
export function lotNames({ lot, lots }: Pick<WorklistRow, 'lot' | 'lots'>): string {
  if (lots === undefined) {
    return lot.code;
  }
  const named = lots.slice(0, LOTS_NAMED_MAX).map(({ code }) => code);
  const unnamedCount = lots.length - named.length;
  return unnamedCount === 0 ? named.join(', ') : `${named.join(', ')} +${unnamedCount}`;
}
