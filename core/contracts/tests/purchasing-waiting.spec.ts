import { moneySchema } from '../src/money';
import { goodsReceiptDetailSchema } from '../src/purchasing-goods-receipt-read';
import {
  waitingChargeSchema,
  waitingLimits,
  waitingPhases,
  waitingStatusQuerySchema,
  waitingStatusSchema,
} from '../src/purchasing-waiting';
import { saveSupplierWaitingTermsSchema } from '../src/purchasing-waiting-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const person = { id, name: 'Asha' };
const namedRef = { id, code: 'S-1', name: 'Supplier' };
const rate = { amount: '600.00', currency: 'BDT' };

const saveTerms = {
  commandId: id,
  businessDate: '2026-12-07',
  supplierId: id,
  expectedVersion: null,
  freeMinutes: 60,
  ratePerHour: rate,
};
const status = {
  expectedReceiptId: id,
  gateVisitId: id,
  gateInAt: '2026-12-07T08:00:00.000Z',
  gateOutAt: null,
  asOf: '2026-12-07T09:30:00.000Z',
  phase: 'waiting',
  terms: { freeMinutes: 60, ratePerHour: rate },
  waitingSeconds: 5400,
  chargeableMinutes: 30,
  amount: { amount: '300.00', currency: 'BDT' },
};
const charge = {
  id,
  gateVisitId: id,
  gateInAt: '2026-12-07T08:00:00.000Z',
  unloadingStartedAt: '2026-12-07T09:30:00.000Z',
  waitingSeconds: 5400,
  freeMinutes: 60,
  chargeableMinutes: 30,
  ratePerHour: rate,
  amount: { amount: '300.00', currency: 'BDT' },
};
const detail = {
  id,
  number: 'GRN-1',
  version: 2,
  status: 'confirmed',
  businessDate: '2026-12-07',
  supplier: namedRef,
  expectedReceiptId: id,
  deliveryNoteRef: null,
  vehicleRef: null,
  startedAt: '2026-12-07T08:00:00.000Z',
  confirmedAt: '2026-12-07T10:00:00.000Z',
  createdBy: person,
  lastSavedBy: person,
  needsApproval: false,
  movementId: id,
  unloading: { state: 'completed', workedSeconds: 1800, runningSince: null, events: [] },
  waitingCharge: null,
  photoFileIds: [],
  lines: [],
};

describe('waiting contract', () => {
  it('#113 TC1 accepts well-formed amounts and refuses malformed ones', () => {
    for (const amount of ['600.00', '0', '0.5000']) {
      expect(moneySchema.safeParse({ amount, currency: 'BDT' }).success, amount).toBe(true);
    }
    for (const amount of ['-1', '1.00001', '1,5']) {
      expect(moneySchema.safeParse({ amount, currency: 'BDT' }).success, amount).toBe(false);
    }
    expect(moneySchema.safeParse({ amount: '1', currency: 'bdt' }).success).toBe(false);
  });

  it('#113 TC3 takes free minutes from 0 to 1440 as whole numbers', () => {
    for (const freeMinutes of [-1, waitingLimits.freeMinutesMax + 1, 1.5]) {
      expect(saveSupplierWaitingTermsSchema.safeParse({ ...saveTerms, freeMinutes }).success).toBe(
        false,
      );
    }
    for (const freeMinutes of [0, waitingLimits.freeMinutesMax]) {
      expect(saveSupplierWaitingTermsSchema.safeParse({ ...saveTerms, freeMinutes }).success).toBe(
        true,
      );
    }
  });

  it('#113 TC4 takes no version for new terms and the version read for a change', () => {
    expect(saveSupplierWaitingTermsSchema.safeParse(saveTerms).success).toBe(true);
    expect(
      saveSupplierWaitingTermsSchema.safeParse({ ...saveTerms, expectedVersion: 3 }).success,
    ).toBe(true);
    expect(
      saveSupplierWaitingTermsSchema.safeParse({ ...saveTerms, expectedVersion: 0 }).success,
    ).toBe(false);
  });

  it('#113 TC5 reads a status without terms and refuses an unknown phase', () => {
    expect(waitingStatusSchema.safeParse({ ...status, terms: null, amount: null }).success).toBe(
      true,
    );
    for (const phase of waitingPhases) {
      expect(waitingStatusSchema.safeParse({ ...status, phase }).success, phase).toBe(true);
    }
    expect(waitingStatusSchema.safeParse({ ...status, phase: 'parked' }).success).toBe(false);
  });

  it('#113 TC6 takes one to fifty expected receipts, each once', () => {
    const ids = (count: number) =>
      Array.from(
        { length: count },
        (_, index) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
      );
    const read = (expectedReceiptIds: unknown) =>
      waitingStatusQuerySchema.safeParse({ expectedReceiptIds }).success;
    expect(read(ids(1))).toBe(true);
    expect(read(ids(waitingLimits.expectedReceiptsPerReadMax))).toBe(true);
    expect(read(ids(2).join(','))).toBe(true);
    expect(read([])).toBe(false);
    expect(read(ids(waitingLimits.expectedReceiptsPerReadMax + 1))).toBe(false);
    expect(read([id, id])).toBe(false);
  });

  it('#113 TC7 carries no waiting charge or a full one on the goods receipt', () => {
    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
    expect(goodsReceiptDetailSchema.safeParse({ ...detail, waitingCharge: charge }).success).toBe(
      true,
    );
    expect(
      waitingChargeSchema.safeParse({ ...charge, amount: { amount: '1', currency: 'x' } }).success,
    ).toBe(false);
    const { waitingCharge: _missing, ...withoutCharge } = detail;
    expect(goodsReceiptDetailSchema.safeParse(withoutCharge).success).toBe(false);
  });

  it('#1993 TC9 reads a status without a held stop as null, and a held stop with its time', () => {
    const heldStop = {
      gateStopId: id,
      reasonCode: 'papers_missing',
      reasonLabel: null,
      stoppedAt: '2026-12-07T07:18:00.000Z',
      heldSeconds: 2520,
    };
    expect(waitingStatusSchema.parse(status).heldStop).toBeNull();
    expect(waitingStatusSchema.parse({ ...status, heldStop }).heldStop).toEqual(heldStop);
    for (const field of ['reasonCode', 'stoppedAt', 'heldSeconds']) {
      const incomplete = { ...heldStop, [field]: undefined };
      expect(
        waitingStatusSchema.safeParse({ ...status, heldStop: incomplete }).success,
        field,
      ).toBe(false);
    }
  });
});
