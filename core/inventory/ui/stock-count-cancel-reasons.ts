/** Neutral cancel reasons for a stock count (Q16). Pack-defined reasons may follow later. */
export const stockCountCancelReasons = [
  'entered_in_error',
  'recount_needed',
  'scope_wrong',
] as const;

export type StockCountCancelReason = (typeof stockCountCancelReasons)[number];
