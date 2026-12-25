import {
  receivingMeasuresSchema,
  receivingTrendWeeks,
  reportPeriodQuerySchema,
  type ReceivingMeasures,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { reportWindowsOf, weekStartOf, weekStartsOf, type DateWindow } from '@loomtiq/periods';
import { dockToStockOf, medianMinutes, type DockToStock } from '../domain/dock-to-stock';
import { findReceiptsConfirmedBetween, type ConfirmedReceipt } from '../infra/measure-queries';
import { activeBranchOf, businessDateFor } from './arrival-window';
import { parseQuery, readInScope, type PurchasingReadCaller } from './read-support';

interface MeasuredReceipt {
  readonly confirmedOn: string;
  /** Confirmed on the business date of its draft. */
  readonly isSameDay: boolean;
  readonly dockToStock: DockToStock;
}

/**
 * The dock-to-stock per receipt. A receipt missing from the map is left out: it has no expected receipt,
 * posted no stock, has no gate-in, or the host cannot say what quality released.
 */
async function findDockToStock(
  tx: AppDatabase,
  caller: PurchasingReadCaller,
  receipts: readonly ConfirmedReceipt[],
): Promise<ReadonlyMap<string, DockToStock>> {
  const { findGateArrivals, findReceiptReleases } = caller.ports;
  if (!findReceiptReleases) {
    return new Map();
  }
  const stocked = receipts.flatMap(({ id, expectedReceiptId, movementId, confirmedAt }) =>
    expectedReceiptId === null || movementId === null
      ? []
      : [{ id, expectedReceiptId, confirmedAt }],
  );
  const arrivals = await findGateArrivals(tx, [
    ...new Set(stocked.map(({ expectedReceiptId }) => expectedReceiptId)),
  ]);
  const arrived = stocked.flatMap(({ id, expectedReceiptId, confirmedAt }) => {
    const gateInAt = arrivals.get(expectedReceiptId)?.gateInAt;
    return gateInAt ? [{ id, gateInAt, confirmedAt }] : [];
  });
  const releases = await findReceiptReleases(tx, {
    branchId: activeBranchOf(caller),
    goodsReceiptIds: arrived.map(({ id }) => id),
  });
  return new Map(
    arrived.map(({ id, gateInAt, confirmedAt }) => [
      id,
      dockToStockOf({ gateInAt, confirmedAt, releases: releases.get(id) ?? null }),
    ]),
  );
}

function dockToStockFigure(receipts: readonly MeasuredReceipt[]) {
  const minutes = receipts.flatMap(({ dockToStock }) =>
    dockToStock.state === 'measured' ? [dockToStock.minutes] : [],
  );
  return {
    medianMinutes: medianMinutes(minutes),
    receiptCount: minutes.length,
    waitingCount: receipts.filter(({ dockToStock }) => dockToStock.state === 'waiting').length,
  };
}

function sameDayFigure(receipts: readonly MeasuredReceipt[]) {
  return {
    sameDay: receipts.filter(({ isSameDay }) => isSameDay).length,
    confirmed: receipts.length,
  };
}

function trendOf(receipts: readonly MeasuredReceipt[], weekStarts: readonly string[]) {
  return weekStarts.map((weekStartsOn) => {
    const ofWeek = receipts.filter(({ confirmedOn }) => weekStartOf(confirmedOn) === weekStartsOn);
    const { medianMinutes: median, receiptCount } = dockToStockFigure(ofWeek);
    return { weekStartsOn, medianMinutes: median, receiptCount };
  });
}

/**
 * Dock-to-stock and "confirmed the same day" at the active branch, for the period and the one before it,
 * and the dock-to-stock of the last weeks. Every figure is worked out from one read of the receipts.
 */
export async function readReceivingMeasures(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<ReceivingMeasures> {
  const { period } = parseQuery(reportPeriodQuerySchema, query);
  const businessDate = await businessDateFor(caller);
  const { current, previous } = reportWindowsOf(period, businessDate);
  const weekStarts = weekStartsOf(businessDate, receivingTrendWeeks);
  const [oldestWeek = previous.from] = weekStarts;
  const from = oldestWeek < previous.from ? oldestWeek : previous.from;
  return readInScope(caller, async (tx) => {
    const confirmed = await findReceiptsConfirmedBetween(tx, {
      branchId: activeBranchOf(caller),
      from,
      to: businessDate,
    });
    const dockToStock = await findDockToStock(tx, caller, confirmed);
    const receipts = confirmed.map((receipt) => ({
      confirmedOn: receipt.confirmedOn,
      isSameDay: receipt.confirmedOn === receipt.businessDate,
      dockToStock: dockToStock.get(receipt.id) ?? { state: 'left_out' as const },
    }));
    const within = (window: DateWindow) =>
      receipts.filter(({ confirmedOn }) => confirmedOn >= window.from && confirmedOn <= window.to);
    return receivingMeasuresSchema.parse({
      dockToStock: {
        current: dockToStockFigure(within(current)),
        previous: dockToStockFigure(within(previous)),
      },
      confirmedSameDay: {
        current: sameDayFigure(within(current)),
        previous: sameDayFigure(within(previous)),
      },
      weeks: trendOf(receipts, weekStarts),
    });
  });
}
