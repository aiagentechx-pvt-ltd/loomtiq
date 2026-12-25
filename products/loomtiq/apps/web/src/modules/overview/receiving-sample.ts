import type { ReceivingMeasures } from '@loomtiq/contracts';

/** Dock-to-stock rose from 27.3 to 31.5 hours; the same-day share rose from 72 to 78 percent. */
export const receivingSample: ReceivingMeasures = {
  dockToStock: {
    current: { medianMinutes: 1890, receiptCount: 41, waitingCount: 3 },
    previous: { medianMinutes: 1638, receiptCount: 38, waitingCount: 0 },
  },
  confirmedSameDay: {
    current: { sameDay: 39, confirmed: 50 },
    previous: { sameDay: 36, confirmed: 50 },
  },
  // The tiles do not read the trend.
  weeks: [],
};
