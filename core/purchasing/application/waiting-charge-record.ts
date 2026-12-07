import type { WaitingTerms } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { firstUnloadingStart, waitingCharge, waitingSeconds } from '../domain/waiting-charge';
import type { GoodsReceiptRecord } from '../infra/goods-receipt-repository';
import { findSupplierWaitingTerms } from '../infra/supplier-waiting-terms-repository';
import { findVisitUnloadingEvents, insertWaitingCharge } from '../infra/waiting-charge-repository';
import type { GateArrival } from './ports';
import type { PurchasingCommandOptions } from './options';

const ENTITY = 'goods_receipt_waiting_charge';

interface ChargeInputs {
  readonly visit: GateArrival;
  readonly terms: WaitingTerms;
  readonly unloadingStartedAt: Date;
}

/** The visit, the supplier's terms and the first unloading start; null when any of them is missing. */
async function findChargeInputs(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  receipt: GoodsReceiptRecord,
): Promise<ChargeInputs | null> {
  if (!receipt.expectedReceiptId) {
    return null;
  }
  const arrivals = await options.ports.findGateArrivals(tx, [receipt.expectedReceiptId]);
  const visit = arrivals.get(receipt.expectedReceiptId);
  if (!visit) {
    return null;
  }
  const stored = await findSupplierWaitingTerms(tx, {
    branchId: receipt.branchId,
    supplierId: receipt.supplierId,
  });
  if (!stored) {
    return null;
  }
  const unloadingStartedAt = firstUnloadingStart(
    await findVisitUnloadingEvents(tx, visit.expectedReceiptIds),
  );
  if (!unloadingStartedAt) {
    return null;
  }
  const rate = { amount: stored.rateAmount, currency: stored.rateCurrency };
  return {
    visit,
    terms: { freeMinutes: stored.freeMinutes, ratePerHour: rate },
    unloadingStartedAt,
  };
}

/**
 * Works out and keeps the waiting charge of the confirming receipt's gate visit. Any missing input
 * (expected receipt, visit, terms, an unloading start) means there is nothing to charge: no row
 * and no audit row, and the confirm goes on. A visit is charged once, by the first receipt confirmed.
 */
export async function recordWaitingCharge(
  options: PurchasingCommandOptions,
  tx: AppDatabase,
  confirming: { receipt: GoodsReceiptRecord; stamp: WriteStamp },
): Promise<AuditedRow[]> {
  const { receipt, stamp } = confirming;
  const inputs = await findChargeInputs(options, tx, receipt);
  if (!inputs) {
    return [];
  }
  const { visit, terms, unloadingStartedAt } = inputs;
  const seconds = waitingSeconds(visit.gateInAt, unloadingStartedAt);
  const { chargeableMinutes, amount } = waitingCharge(seconds, terms);
  const id = uuidv7();
  const written = await insertWaitingCharge(tx, {
    id,
    goodsReceipt: { id: receipt.id, branchId: receipt.branchId },
    gateVisitId: visit.gateVisitId,
    gateInAt: visit.gateInAt,
    unloadingStartedAt,
    waitingSeconds: seconds,
    freeMinutes: terms.freeMinutes,
    chargeableMinutes,
    rate: terms.ratePerHour,
    amount,
    stamp,
  });
  if (!written) {
    return [];
  }
  return [
    {
      entity: ENTITY,
      entityId: id,
      action: 'insert',
      branchId: receipt.branchId,
      fields: [
        { field: 'goods_receipt_id', after: receipt.id },
        { field: 'gate_visit_id', after: visit.gateVisitId },
        { field: 'waiting_seconds', after: seconds },
        { field: 'chargeable_minutes', after: chargeableMinutes },
        { field: 'amount_amount', after: amount.amount },
        { field: 'amount_currency', after: amount.currency },
      ],
    },
  ];
}
