import type { ReceivingMeasures } from '@loomtiq/contracts';

const RECEIPTS_A_WEEK = 9;

/** The median minutes of twelve weeks, by their Monday. No receipt was released in the fifth. */
const weekMedians = [
  ['2026-10-05', 2520],
  ['2026-10-12', 2388],
  ['2026-10-19', 2586],
  ['2026-10-26', 2304],
  ['2026-11-02', null],
  ['2026-11-09', 2352],
  ['2026-11-16', 2136],
  ['2026-11-23', 2184],
  ['2026-11-30', 2046],
  ['2026-12-07', 2100],
  ['2026-12-14', 1968],
  ['2026-12-21', 1890],
] as const;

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
  weeks: weekMedians.map(([weekStartsOn, medianMinutes]) => ({
    weekStartsOn,
    medianMinutes,
    receiptCount: medianMinutes === null ? 0 : RECEIPTS_A_WEEK,
  })),
};
