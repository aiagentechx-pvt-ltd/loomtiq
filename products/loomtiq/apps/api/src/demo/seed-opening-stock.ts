/** Stock already in the store, so the first request can be allocated before any inbound. */
export const demoOpeningStock = {
  locationCode: 'STO-A1',
  lines: [
    { itemCode: 'FAB-WOV-01', value: '120', lotCode: 'WOV-LOT-1' },
    { itemCode: 'BTN-SHELL-01', value: '600' },
    { itemCode: 'ZIP-NYL-01', value: '100' },
  ],
} as const;

/** A second store for stock-count demos; no material request names these labels. */
export const demoOpeningStockB1 = {
  locationCode: 'STO-B1',
  lines: [{ itemCode: 'LBL-CARE-01', value: '400' }],
} as const;
