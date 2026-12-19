import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteError, WriteErrorCode } from '@loomtiq/write';
import { gateCommandErrors, gateVisitDetailsSchema } from '@loomtiq/contracts';
import { asUser, auditEntryProbe, expectPostgres } from '@loomtiq/testing';
import { GateController } from '../../api/gate.controller';
import type { GateRequest } from '../../api/request';
import { recordGateInCommand } from '../../index';
import { gateVisit, gateVisitExpectedReceipt } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  catalogue,
  database,
  ExpectedReceipts,
  home,
  optionsFor,
  readAs,
  storeGateOut,
  storeVisit,
} from './gate-fixture';

const receipts = new ExpectedReceipts();

function gateInBody(expectedReceiptIds: string[], overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: 'TRK-4471',
    driverName: 'Ravi',
    expectedReceiptIds,
    ...overrides,
  };
}

async function recordGateIn(body: unknown) {
  return executeCommand(
    await callerWith(home().user),
    recordGateInCommand(optionsFor(receipts)),
    body,
  );
}

function storedVisits() {
  return readAs(home().user, (tx) => tx.select().from(gateVisit));
}

function storedLinks() {
  return readAs(home().user, (tx) => tx.select().from(gateVisitExpectedReceipt));
}

const fullDetails = {
  driverPhone: '+91 98450 12345',
  containerRef: 'MSKU7712345',
  sealRef: 'SEAL-77',
  invoiceRef: 'INV-2026-114',
  deliveryNoteRef: 'DN-8812',
  grossWeight: { value: '18250.5', unit: 'kg' },
  invoiceGrossWeight: { value: '18190', unit: 'kg' },
};

const RECORDED = 'recorded';

/** `recorded`, or the code of the refusal; any other failure is a test failure. */
async function outcomeOf(body: unknown): Promise<string> {
  try {
    await recordGateIn(body);
    return RECORDED;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
}

async function expectNothingStored() {
  expect(await storedVisits()).toHaveLength(0);
  expect(await storedLinks()).toHaveLength(0);
}

describe('gate-in', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#116 TC1 stores one visit stamped by the server, links both receipts and audits it', async () => {
    const first = receipts.add('submitted');
    const second = receipts.add('submitted');
    const before = Date.now();

    const saved = await recordGateIn(gateInBody([first, second]));

    const after = Date.now();
    const [visit] = await storedVisits();
    expect(await storedVisits()).toHaveLength(1);
    expect(visit).toMatchObject({
      vehicleRef: 'TRK-4471',
      driverName: 'Ravi',
      gateOutAt: null,
      branchId: home().branch.id,
      recordedById: home().user.id,
      recordedByName: home().user.email,
    });
    expect(visit?.gateInAt.toISOString()).toBe(saved.data.gateInAt);
    expect(visit?.gateInAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(visit?.gateInAt.getTime()).toBeLessThanOrEqual(after);
    expect(saved.data).toMatchObject({ gateVisitId: visit?.id, gateOutAt: null });

    const links = await storedLinks();
    expect(links.map((link) => link.expectedReceiptId).sort()).toEqual([first, second].sort());
    expect(links.every((link) => link.onSite && link.gateVisitId === visit?.id)).toBe(true);

    const audit = await auditedValues(home().user, saved.data.gateVisitId);
    expect(audit.get('vehicle_ref')).toBe('TRK-4471');
    expect(audit.get('gate_in_at')).toBe(saved.data.gateInAt);
  });

  it('#116 TC1 ignores an instant the client sends', async () => {
    const id = receipts.add('submitted');

    await recordGateIn(gateInBody([id], { gateInAt: '2020-01-01T00:00:00.000Z' }));

    const [visit] = await storedVisits();
    expect(visit?.gateInAt.getUTCFullYear()).not.toBe(2020);
  });

  it('#116 TC2 refuses an unknown expected receipt and writes nothing', async () => {
    const outcome = await outcomeOf(gateInBody([uuidv7()]));

    expect(outcome).toBe(gateCommandErrors.expectedReceiptNotFound.code);
    await expectNothingStored();
  });

  it('#116 TC3 refuses a draft and a voided expected receipt and writes nothing', async () => {
    const submitted = receipts.add('submitted');
    for (const status of ['draft', 'voided']) {
      const outcome = await outcomeOf(gateInBody([submitted, receipts.add(status)]));

      expect(outcome).toBe(gateCommandErrors.expectedReceiptNotSubmitted.code);
    }
    await expectNothingStored();
  });

  it('#116 TC4 refuses an expected receipt of another branch as not found', async () => {
    const elsewhere = receipts.add('submitted', home().otherBranch.id);

    const outcome = await outcomeOf(gateInBody([elsewhere]));

    expect(outcome).toBe(gateCommandErrors.expectedReceiptNotFound.code);
    await expectNothingStored();
  });

  it('#116 TC5 refuses an expected receipt already on a vehicle that has not left', async () => {
    const id = receipts.add('submitted');
    await recordGateIn(gateInBody([id]));

    const outcome = await outcomeOf(gateInBody([id]));

    expect(outcome).toBe(gateCommandErrors.expectedReceiptOnSite.code);
    expect(await storedVisits()).toHaveLength(1);
  });

  it('#116 TC5 lets one guard win when two record the same expected receipt together', async () => {
    const id = receipts.add('submitted');

    const outcomes = await Promise.all([
      outcomeOf(gateInBody([id])),
      outcomeOf(gateInBody([id], { vehicleRef: 'TRK-9000' })),
    ]);

    expect(outcomes.sort()).toEqual([gateCommandErrors.expectedReceiptOnSite.code, RECORDED]);
    expect(await storedVisits()).toHaveLength(1);
    expect(await storedLinks()).toHaveLength(1);
  });

  it('#116 TC5 accepts the expected receipt again once its vehicle has left', async () => {
    const id = receipts.add('submitted');
    const first = await recordGateIn(gateInBody([id]));
    await storeGateOut(home().user, first.data.gateVisitId, new Date());

    await recordGateIn(gateInBody([id]));

    expect(await storedVisits()).toHaveLength(2);
  });

  it('#116 TC6 returns the stored result for the same command id and body, with one visit', async () => {
    const id = receipts.add('submitted');
    const body = gateInBody([id]);

    const first = await recordGateIn(body);
    const retry = await recordGateIn(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedVisits()).toHaveLength(1);
  });

  it('#116 TC6 refuses the same command id with a different body', async () => {
    const id = receipts.add('submitted');
    const body = gateInBody([id]);
    await recordGateIn(body);

    await expect(recordGateIn({ ...body, driverName: 'Someone Else' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });
});

describe('gate-in details', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#723 TC1a stores every detail on the visit row, with weights as six-decimal strings', async () => {
    const saved = await recordGateIn(
      gateInBody([receipts.add('submitted')], { details: fullDetails }),
    );

    const [visit] = await readAs(home().user, (tx) =>
      tx.select().from(gateVisit).where(eq(gateVisit.id, saved.data.gateVisitId)),
    );
    expect(visit).toMatchObject({
      driverPhone: fullDetails.driverPhone,
      containerRef: fullDetails.containerRef,
      sealRef: fullDetails.sealRef,
      invoiceRef: fullDetails.invoiceRef,
      deliveryNoteRef: fullDetails.deliveryNoteRef,
      grossWeightValue: '18250.500000',
      grossWeightUnit: 'kg',
      invoiceGrossWeightValue: '18190.000000',
      invoiceGrossWeightUnit: 'kg',
    });
  });

  it('#723 TC2a stores no detail for the old payload', async () => {
    await recordGateIn(gateInBody([receipts.add('submitted')]));

    const [visit] = await storedVisits();
    expect(visit).toMatchObject({
      driverPhone: null,
      containerRef: null,
      sealRef: null,
      invoiceRef: null,
      deliveryNoteRef: null,
      grossWeightValue: null,
      grossWeightUnit: null,
      invoiceGrossWeightValue: null,
      invoiceGrossWeightUnit: null,
    });
  });

  it('#723 TC3 returns the stored result for the same id and body, and refuses another seal', async () => {
    const body = gateInBody([receipts.add('submitted')], { details: fullDetails });

    const first = await recordGateIn(body);
    const retry = await recordGateIn(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedVisits()).toHaveLength(1);
    await expect(
      recordGateIn({ ...body, details: { ...fullDetails, sealRef: 'SEAL-78' } }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#723 TC1e refuses checks and photos, storing and auditing nothing', async () => {
    const id = receipts.add('submitted');

    for (const details of [
      { checks: [{ key: 'seal_intact', passed: true }] },
      { photoFileIds: [uuidv7()] },
    ]) {
      expect(await outcomeOf(gateInBody([id], { details }))).toBe(WriteErrorCode.invalid);
    }

    await expectNothingStored();
    const audit = await readAs(home().user, (tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entity, 'gate_visit')),
    );
    expect(audit).toEqual([]);
  });

  it('#723 TC4 audits the details that were sent and no others', async () => {
    const saved = await recordGateIn(
      gateInBody([receipts.add('submitted')], {
        details: { sealRef: 'SEAL-77', grossWeight: { value: '18250.5', unit: 'kg' } },
      }),
    );

    const audit = await auditedValues(home().user, saved.data.gateVisitId);

    expect(audit.get('seal_ref')).toBe('SEAL-77');
    expect(audit.get('gross_weight')).toBe('18250.5 kg');
    for (const unsent of ['driver_phone', 'container_ref', 'invoice_ref', 'delivery_note_ref']) {
      expect(audit.has(unsent)).toBe(false);
    }
    expect(audit.has('invoice_gross_weight')).toBe(false);
  });

  it('#723 TC5 refuses a weight with a bad unit code, a zero value or no unit in the database', async () => {
    const stored = (grossWeight: { value: string; unit: string }) =>
      storeVisit(home().user, {
        branchId: home().branch.id,
        expectedReceiptIds: [uuidv7()],
        gateInAt: new Date(),
        details: { ...gateVisitDetailsSchema.parse({}), grossWeight },
      });

    await expectPostgres('23514', () => stored({ value: '100', unit: 'kg!' }));
    await expectPostgres('23514', () => stored({ value: '100', unit: '' }));
    await expectPostgres('23514', () => stored({ value: '0', unit: 'kg' }));
    expect(await storedVisits()).toHaveLength(0);
    const visitId = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [uuidv7()],
      gateInAt: new Date(),
    });
    await expectPostgres('23514', () =>
      asUser(database, home().user, (tx) =>
        tx
          .update(gateVisit)
          .set({ grossWeightValue: '5.000000', grossWeightUnit: null })
          .where(eq(gateVisit.id, visitId)),
      ),
    );
  });
});

describe('gate-in route', () => {
  beforeEach(async () => {
    await database.reset();
  });

  function requestAt(branchId: string | null): GateRequest {
    const { user } = home();
    return {
      accessPrincipal: {
        loginId: user.email,
        permissions: new Set(ALL_KEYS),
        auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
        activeBranchId: branchId,
      },
    };
  }

  const controller = () =>
    new GateController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(receipts).ports,
    });

  it('#116 TC8 records a gate-in at the active branch', async () => {
    const id = receipts.add('submitted');

    const saved = await controller().recordGateIn(requestAt(home().branch.id), gateInBody([id]));

    const [visit] = await readAs(home().user, (tx) =>
      tx.select().from(gateVisit).where(eq(gateVisit.id, saved.data.gateVisitId)),
    );
    expect(visit?.branchId).toBe(home().branch.id);
  });

  it('#116 TC8 refuses a gate-in when no branch is active', async () => {
    const id = receipts.add('submitted');

    await expect(
      controller().recordGateIn(requestAt(null), gateInBody([id])),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    expect(await storedVisits()).toHaveLength(0);
  });
});
