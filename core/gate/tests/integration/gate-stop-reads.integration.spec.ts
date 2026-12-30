import { PermissionCatalogue } from '@loomtiq/auth';
import { gateStopErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { GateController } from '../../api/gate.controller';
import type { GateRequest } from '../../api/request';
import { readGateStop, readGateStops } from '../../application/read-gate-stops';
import type { GateReadCaller } from '../../application/read-gate-visit';
import { database, ExpectedReceipts, home, storeStop } from './gate-fixture';
import { gateIn, gateInBody, receipts as arriving } from './let-in-fixture';

const receipts = new ExpectedReceipts();
const NOW = new Date('2026-12-07T06:00:00.000Z');
const MILLIS_PER_MINUTE = 60_000;
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * MILLIS_PER_MINUTE);

function readerFor(user: SeededUser = home().user, now: Date = NOW): GateReadCaller {
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: receipts.lookup },
    now: () => now,
  };
}

const stopAt = (stoppedAt: Date, stop: Partial<Parameters<typeof storeStop>[1]> = {}) =>
  storeStop(home().user, { branchId: home().branch.id, stoppedAt, ...stop });

const controllerOf = () =>
  new GateController({ ...readerFor(), catalogue: new PermissionCatalogue() });

function requestAt(activeBranchId: string): GateRequest {
  const permissions = new Set(['gate.stop.view']);
  const { auth } = readerFor();
  return { accessPrincipal: { loginId: 'guard', permissions, auth, activeBranchId } };
}

describe('the reads of the stops', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2004 TC1 lists only the held vehicles, with how long each has been held', async () => {
    const held = await stopAt(minutesAgo(40));
    await stopAt(minutesAgo(30), { status: 'turned_away' });

    const { rows, total } = await readGateStops(readerFor(), home().branch.id, {});

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: held,
      status: 'held',
      heldSeconds: 2400,
      asOf: NOW.toISOString(),
      decision: null,
    });
    expect(total).toBe(1);
  });

  it('#2004 TC2 counts the time of a vehicle that was let in up to its decision', async () => {
    const id = await stopAt(new Date(Date.now() - 5 * MILLIS_PER_MINUTE));
    await gateIn(gateInBody([arriving.add('submitted')], { gateStopId: id }));

    const decided = await readGateStop(readerFor(), home().branch.id, id);
    const later = await readGateStop(
      readerFor(home().user, new Date('2027-12-07T06:00:00Z')),
      home().branch.id,
      id,
    );

    const { decidedAt } = decided.decision ?? {};
    expect(decided.status).toBe('let_in');
    expect(decided.heldSeconds).toBe(
      Math.floor((Date.parse(decidedAt ?? '') - Date.parse(decided.stoppedAt)) / 1000),
    );
    expect(later.heldSeconds).toBe(decided.heldSeconds);
  });

  it('#2004 TC3 gives the stops in pages, newest first, with the total on each', async () => {
    const [oldest, middle, newest] = [
      await stopAt(minutesAgo(30)),
      await stopAt(minutesAgo(20)),
      await stopAt(minutesAgo(10)),
    ];

    const first = await readGateStops(readerFor(), home().branch.id, { pageSize: 2 });
    const second = await readGateStops(readerFor(), home().branch.id, {
      pageSize: 2,
      pageToken: first.nextPageToken,
    });

    expect(first.rows.map((row) => row.id)).toEqual([newest, middle]);
    expect(second.rows.map((row) => row.id)).toEqual([oldest]);
    expect(second.nextPageToken).toBeNull();
    expect([first.total, second.total]).toEqual([3, 3]);
  });

  it('#2004 TC4 shows no stop of another branch or another tenant, on the list or by id', async () => {
    const elsewhere = await stopAt(minutesAgo(10), { branchId: home().otherBranch.id });
    const outsiders = [
      home().tenant.users.branch[0],
      database.fixture.tenants[1]?.users.corporate,
    ].filter((user) => user !== undefined);

    expect(outsiders).toHaveLength(2);
    for (const outsider of outsiders) {
      expect((await readGateStops(readerFor(outsider), home().otherBranch.id, {})).rows).toEqual(
        [],
      );
      const outcome = await readGateStop(
        readerFor(outsider),
        home().otherBranch.id,
        elsewhere,
      ).catch((error: unknown) => error);
      expect(outcome).toBeInstanceOf(WriteError);
      expect((outcome as WriteError).toBody().code).toBe(gateStopErrors.gateStopNotFound.code);
    }
  });

  it('#2466 TC1 lists and counts the held vehicles of the active branch only', async () => {
    const here = await stopAt(minutesAgo(20));
    const elsewhere = await stopAt(minutesAgo(10), { branchId: home().otherBranch.id });

    const listAt = (activeBranchId: string) => controllerOf().stops(requestAt(activeBranchId), {});

    expect((await listAt(home().branch.id)).data).toMatchObject({ rows: [{ id: here }], total: 1 });
    expect((await listAt(home().otherBranch.id)).data).toMatchObject({
      rows: [{ id: elsewhere }],
      total: 1,
    });
  });

  it('#2472 TC2 does not find a stop of another branch by its id', async () => {
    const { branch, otherBranch } = home();
    const elsewhere = await stopAt(minutesAgo(10), { branchId: otherBranch.id });

    const found = await controllerOf().stop(requestAt(otherBranch.id), elsewhere);
    const outcome = await controllerOf()
      .stop(requestAt(branch.id), elsewhere)
      .catch((error: unknown) => error);

    expect(found.data.id).toBe(elsewhere);
    expect(outcome).toBeInstanceOf(WriteError);
    expect((outcome as WriteError).toBody().code).toBe(gateStopErrors.gateStopNotFound.code);
  });

  it('#2466 TC2 leaves the vehicles of another branch out of every page', async () => {
    const older = await stopAt(minutesAgo(30));
    await stopAt(minutesAgo(20), { branchId: home().otherBranch.id });
    const newer = await stopAt(minutesAgo(10));

    const first = await readGateStops(readerFor(), home().branch.id, { pageSize: 1 });
    const second = await readGateStops(readerFor(), home().branch.id, {
      pageSize: 1,
      pageToken: first.nextPageToken,
    });

    expect(first.rows.map((row) => row.id)).toEqual([newer]);
    expect(second.rows.map((row) => row.id)).toEqual([older]);
    expect(second.nextPageToken).toBeNull();
  });

  it('#2004 TC5 gives the receipt numbers and the photos in the order recorded', async () => {
    const expectedReceiptIds = [receipts.add('submitted'), receipts.add('submitted')];
    const photoFileIds = [uuidv7(), uuidv7()];
    const id = await stopAt(minutesAgo(10), { expectedReceiptIds, photoFileIds });
    const known = await receipts.lookup(database.app, expectedReceiptIds);

    const stop = await readGateStop(readerFor(), home().branch.id, id);

    expect(stop.expectedReceipts).toEqual(
      expectedReceiptIds.map((receiptId) => ({
        id: receiptId,
        number: known.get(receiptId)?.number,
      })),
    );
    expect(stop.photoFileIds).toEqual(photoFileIds);
  });

  it('#2004 TC6 shows no number for a receipt the caller cannot see', async () => {
    const unseen = uuidv7();
    await stopAt(minutesAgo(10), { expectedReceiptIds: [unseen] });

    const { rows } = await readGateStops(readerFor(), home().branch.id, {});

    expect(rows[0]?.expectedReceipts).toEqual([{ id: unseen, number: null }]);
  });
});
