import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, defineTenantIsolation, expectPostgres, type SeededTenant } from '@loomtiq/testing';
import { isUniqueViolationOn } from '@loomtiq/write';
import { findOpenStopLinks, findStopById } from '../../infra/gate-stop-repository';
import {
  gateStop,
  gateStopExpectedReceipt,
  gateStopPhoto,
  gateVisit,
  OPEN_STOP_FOR_RECEIPT_INDEX,
  VISIT_OF_STOP_INDEX,
} from '../../infra/schema';
import {
  database,
  home,
  insertStopIn,
  readAs,
  storeStop,
  storeVisit,
  type StoredStop,
} from './gate-fixture';
import { isolationSubject } from './gate-isolation';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

type ChildTable = PgTable & { id: PgColumn; gateStopId: PgColumn; updatedBy: PgColumn };

/** A stop with one link and one photo at the tenant's first branch. Gives the stop id. */
function insertStopFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  return insertStopIn(tx, tenant.users.corporate, {
    branchId: tenant.branches[0]?.id ?? '',
    stoppedAt: new Date(),
    expectedReceiptIds: [uuidv7()],
    photoFileIds: [uuidv7()],
  });
}

const childOfStop = (table: ChildTable) => async (tx: AppDatabase, tenant: SeededTenant) => {
  const gateStopId = await insertStopFor(tx, tenant);
  const [row] = await tx
    .select({ id: table.id })
    .from(table)
    .where(eq(table.gateStopId, gateStopId));
  if (typeof row?.id !== 'string') {
    throw new Error(`stop ${gateStopId} has no child row`);
  }
  return row.id;
};

// #1998 TC4: two-tenant isolation
defineTenantIsolation(isolationSubject(gateStop, 'gate_stop', insertStopFor));
defineTenantIsolation(
  isolationSubject(
    gateStopExpectedReceipt,
    'gate_stop_expected_receipt',
    childOfStop(gateStopExpectedReceipt),
  ),
);
defineTenantIsolation(
  isolationSubject(gateStopPhoto, 'gate_stop_photo', childOfStop(gateStopPhoto)),
);

describe('gate stop tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const at = () => ({ branchId: home().branch.id, stoppedAt: new Date() });
  const changeStop = (id: string, values: Partial<typeof gateStop.$inferInsert>) =>
    asUser(database, home().user, (tx) =>
      tx.update(gateStop).set(values).where(eq(gateStop.id, id)),
    );
  const visitOf = async (gateStopId: string) => {
    const id = await storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [uuidv7()],
    });
    await asUser(database, home().user, (tx) =>
      tx.update(gateVisit).set({ gateStopId }).where(eq(gateVisit.id, id)),
    );
  };

  it('#1998 TC1 refuses a second held stop for the same expected receipt', async () => {
    const stop: StoredStop = { ...at(), expectedReceiptIds: [uuidv7()] };
    const held = await storeStop(home().user, stop);

    await expect(storeStop(home().user, stop)).rejects.toSatisfy((error) =>
      isUniqueViolationOn(error, OPEN_STOP_FOR_RECEIPT_INDEX),
    );

    const links = await readAs(home().user, (tx) =>
      findOpenStopLinks(tx, stop.expectedReceiptIds ?? []),
    );
    expect(links.map((link) => link.gateStopId)).toEqual([held]);
  });

  it('#1998 TC2 takes a new stop for an expected receipt whose stop is decided', async () => {
    const stop: StoredStop = { ...at(), expectedReceiptIds: [uuidv7()] };
    await storeStop(home().user, { ...stop, status: 'turned_away' });

    const held = await storeStop(home().user, stop);

    const links = await readAs(home().user, (tx) =>
      findOpenStopLinks(tx, stop.expectedReceiptIds ?? []),
    );
    expect(links.map((link) => link.gateStopId)).toEqual([held]);
  });

  it('#1998 TC3 refuses a held stop with a decision, and a decided one without its person, instant or reason', async () => {
    const held = await storeStop(home().user, at());
    const turnedAway = await storeStop(home().user, { ...at(), status: 'turned_away' });

    await expectPostgres(CHECK_VIOLATION, () => changeStop(held, { decisionNote: 'Late' }));
    await expectPostgres(CHECK_VIOLATION, () => changeStop(held, { status: 'let_in' }));
    await expectPostgres(CHECK_VIOLATION, () => changeStop(held, { status: 'parked' as never }));
    await expectPostgres(CHECK_VIOLATION, () =>
      changeStop(turnedAway, { decisionReasonCode: null }),
    );
    await expectPostgres(CHECK_VIOLATION, () => changeStop(turnedAway, { decidedAt: new Date(0) }));
  });

  it('#1998 TC5 refuses a visit that names a stop of another branch', async () => {
    const elsewhere = await storeStop(home().user, {
      branchId: home().otherBranch.id,
      stoppedAt: new Date(),
    });

    await expectPostgres(FOREIGN_KEY_VIOLATION, () => visitOf(elsewhere));
  });

  it('#1998 TC6 refuses a second visit for the same stop', async () => {
    const stop = await storeStop(home().user, at());
    await visitOf(stop);

    await expect(visitOf(stop)).rejects.toSatisfy((error) =>
      isUniqueViolationOn(error, VISIT_OF_STOP_INDEX),
    );
  });

  it('#1998 TC7 stores a visit without a stop as before', async () => {
    const id = await storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [uuidv7()],
    });

    const [visit] = await readAs(home().user, (tx) =>
      tx.select().from(gateVisit).where(eq(gateVisit.id, id)),
    );
    expect(visit?.gateStopId).toBeNull();
  });

  it('#1998 writes a vehicle turned away at once with its own person, instant and reason as the decision', async () => {
    const id = await storeStop(home().user, { ...at(), status: 'turned_away' });

    const stop = await readAs(home().user, (tx) => findStopById(tx, id));

    expect(stop?.decidedById).toBe(stop?.stoppedById);
    expect(stop?.decidedAt).toEqual(stop?.stoppedAt);
    expect(stop?.decisionReasonCode).toBe(stop?.reasonCode);
  });
});
