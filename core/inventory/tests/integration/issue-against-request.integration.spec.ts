import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  cancelMaterialRequestCommand,
  issueAgainstRequestCommand,
  releaseReservationsCommand,
  reverseMovementCommand,
} from '../../index';
import { materialRequest } from '../../infra/material-request-schema';
import { findReservations } from '../../infra/reservation-repository';
import { movement } from '../../infra/schema';
import { allocate, raise, receive, reservedAt as reservedAtKey } from './allocation-fixtures';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const withRelease = new Set(['inventory.allocation.cancel']);
const withCancel = new Set(['inventory.material-request.cancel']);
const withIssue = new Set(['inventory.issue-production.save']);
const withReversal = new Set(['inventory.reversal.save']);

const issue = () => issueAgainstRequestCommand({ branchId: branchId(), ports });

function issueBody(
  materialRequestId: string,
  lines: readonly { reservationId: string; value: string }[],
  commandId = uuidv7(),
) {
  return {
    commandId,
    businessDate: '2026-12-11',
    materialRequestId,
    lines: lines.map((line) => ({
      reservationId: line.reservationId,
      quantity: { value: line.value, unit: 'KGM' },
    })),
  };
}

async function issueAs(body: ReturnType<typeof issueBody>, granted = withIssue) {
  return executeCommand(await callerOf(clerk(), granted), issue(), body);
}

/** A request for one item with stock received and held for it. */
async function heldRequest(requested: string, onHand = '10') {
  const itemId = await seedItem({ unit: 'KGM' });
  const keyId = await receive(itemId, onHand);
  const raised = await raise([{ itemId, value: requested }]);
  const [reservationId = ''] = await allocate(raised.lineIds);
  return { ...raised, itemId, keyId, reservationId };
}

async function reservedAt(stockKeyId: string) {
  return reservedAtKey(database, stockKeyId);
}

async function storedReservation(id: string) {
  const [row] = await asUser(database, clerk(), (tx) => findReservations(tx, [id]));
  return row;
}

async function stateOf(requestId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ state: materialRequest.state })
      .from(materialRequest)
      .where(eq(materialRequest.id, requestId)),
  );
  return row?.state;
}

async function movementCount() {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select({ id: movement.id }).from(movement),
  );
  return rows.length;
}

describe('MRI-T09 issue against a request', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1642 TC3, MRI-T09 TC1 issues a held line in full onto the place, frees the hold, posts one ledger row and closes the request', async () => {
    const held = await heldRequest('4');
    expect(await reservedAt(held.keyId)).toBe('4.000000');

    const { data: issued } = await issueAs(
      issueBody(held.requestId, [{ reservationId: held.reservationId, value: '4' }]),
    );

    expect(issued.requestState).toBe('closed');
    expect(issued.lines).toHaveLength(1);
    expect(issued.lines[0]).toMatchObject({
      reservationId: held.reservationId,
      fromStockKeyId: held.keyId,
    });
    expect(await balanceOf(issued.lines[0]?.toStockKeyId ?? '')).toBe('4.000000');
    expect(await balanceOf(held.keyId)).toBe('6.000000');
    expect(await reservedAt(held.keyId)).toBe('0.000000');
    expect(await storedReservation(held.reservationId)).toMatchObject({
      consumedBase: '4.000000',
      releasedBase: '0.000000',
    });
    const [posted] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, issued.movementId)),
    );
    expect(posted).toMatchObject({
      movementType: 'issue_production',
      sourceDocumentType: 'material_request',
      sourceDocumentId: held.requestId,
    });
    expect(posted?.sourceDocumentCode).toMatch(/^MR-/);
    expect(await stateOf(held.requestId)).toBe('closed');
  });

  it('MRI-T09 TC2, #1477 TC4 keeps the rest reserved and the request open after a partial issue', async () => {
    const held = await heldRequest('4');

    const { data: issued } = await issueAs(
      issueBody(held.requestId, [{ reservationId: held.reservationId, value: '1.5' }]),
    );

    expect(issued.requestState).toBe('open');
    expect(await reservedAt(held.keyId)).toBe('2.500000');
    expect(await storedReservation(held.reservationId)).toMatchObject({
      consumedBase: '1.500000',
    });
    expect(await stateOf(held.requestId)).toBe('open');
  });

  it('MRI-T09 TC3 refuses more than held, a released hold, another request hold and a cancelled request, posting nothing', async () => {
    const held = await heldRequest('4');
    const released = await heldRequest('3');
    await executeCommand(
      await callerOf(clerk(), withRelease),
      releaseReservationsCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        reasonCode: 'plan_changed',
        reservationIds: [released.reservationId],
      },
    );
    const other = await heldRequest('2');
    const cancelled = await heldRequest('2');
    await executeCommand(
      await callerOf(clerk(), withCancel),
      cancelMaterialRequestCommand({ branchId: branchId() }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        materialRequestId: cancelled.requestId,
        expectedVersion: 1,
        reasonCode: 'no_longer_needed',
      },
    );
    const before = await movementCount();

    await expect(
      issueAs(issueBody(held.requestId, [{ reservationId: held.reservationId, value: '4.5' }])),
    ).rejects.toMatchObject({ refusalCode: 'issue_exceeds_reservation' });
    await expect(
      issueAs(
        issueBody(released.requestId, [{ reservationId: released.reservationId, value: '1' }]),
      ),
    ).rejects.toMatchObject({ refusalCode: 'reservation_not_open' });
    await expect(
      issueAs(issueBody(held.requestId, [{ reservationId: other.reservationId, value: '1' }])),
    ).rejects.toMatchObject({ refusalCode: 'reservation_not_open' });
    await expect(
      issueAs(
        issueBody(cancelled.requestId, [{ reservationId: cancelled.reservationId, value: '1' }]),
      ),
    ).rejects.toMatchObject({ refusalCode: 'request_not_open' });

    expect(await movementCount()).toBe(before);
    expect(await reservedAt(held.keyId)).toBe('4.000000');
    expect(await storedReservation(held.reservationId)).toMatchObject({
      consumedBase: '0.000000',
    });
  });

  it('MRI-T09 TC4 refuses a user without the issue permission and posts nothing', async () => {
    const held = await heldRequest('4');
    const before = await movementCount();

    await expect(
      issueAs(
        issueBody(held.requestId, [{ reservationId: held.reservationId, value: '4' }]),
        new Set(),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });

    expect(await movementCount()).toBe(before);
    expect(await reservedAt(held.keyId)).toBe('4.000000');
    expect(await stateOf(held.requestId)).toBe('open');
  });

  it('MRI-T09 TC5 returns the stored result for the same command id and refuses another body', async () => {
    const held = await heldRequest('4');
    const body = issueBody(held.requestId, [{ reservationId: held.reservationId, value: '2' }]);
    const before = await movementCount();

    const first = await issueAs(body);
    const replay = await issueAs(body);

    expect(replay.data).toEqual(first.data);
    expect(await movementCount()).toBe(before + 1);
    await expect(
      issueAs({
        ...body,
        lines: [{ reservationId: held.reservationId, quantity: { value: '3', unit: 'KGM' } }],
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await storedReservation(held.reservationId)).toMatchObject({
      consumedBase: '2.000000',
    });
  });

  it('MRI-T09 TC6 refuses reversing an issue made against a request', async () => {
    const held = await heldRequest('4');
    const { data: issued } = await issueAs(
      issueBody(held.requestId, [{ reservationId: held.reservationId, value: '4' }]),
    );

    await expect(
      executeCommand(
        await callerOf(clerk(), withReversal),
        reverseMovementCommand({ branchId: branchId(), ports }),
        {
          commandId: uuidv7(),
          businessDate: '2026-12-11',
          reasonCode: 'correction',
          movementId: issued.movementId,
        },
      ),
    ).rejects.toMatchObject({ refusalCode: 'reversal_not_allowed' });
  });
});
