import { and, eq } from 'drizzle-orm';
import { materialRequestErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  cancelMaterialRequestCommand,
  closeMaterialRequestCommand,
  issueAgainstRequestCommand,
} from '../../index';
import { materialRequest } from '../../infra/material-request-schema';
import { movement } from '../../infra/schema';
import { allocate, raise, receive, reservedAt } from './allocation-fixtures';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const withCancel = new Set(['inventory.material-request.cancel']);
const withIssue = new Set(['inventory.issue-production.save']);
const FIRST_VERSION = 1;

const closing = () => closeMaterialRequestCommand({ branchId: branchId() });

function closeBody(materialRequestId: string, version = FIRST_VERSION) {
  return { commandId: uuidv7(), materialRequestId, version };
}

async function close(body: ReturnType<typeof closeBody>, granted = withCancel) {
  return executeCommand(await callerOf(clerk(), granted), closing(), body);
}

async function issue(held: { requestId: string; reservationId: string }, value: string) {
  return executeCommand(
    await callerOf(clerk(), withIssue),
    issueAgainstRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-11',
      materialRequestId: held.requestId,
      lines: [{ reservationId: held.reservationId, quantity: { value, unit: 'KGM' } }],
    },
  );
}

/** A request for 4 kg, held in full, of which 2 kg are issued. */
async function halfIssuedRequest() {
  const itemId = await seedItem({ unit: 'KGM' });
  const keyId = await receive(itemId, '10');
  const raised = await raise([{ itemId, value: '4' }]);
  const [reservationId = ''] = await allocate(raised.lineIds);
  const held = { ...raised, keyId, reservationId };
  await issue(held, '2');
  return held;
}

async function storedRequest(requestId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ state: materialRequest.state, version: materialRequest.version })
      .from(materialRequest)
      .where(eq(materialRequest.id, requestId)),
  );
  return row;
}

async function recordedChanges(entityId: string, fieldName: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ before: auditEntryProbe.beforeValue, after: auditEntryProbe.afterValue })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entityId, entityId), eq(auditEntryProbe.fieldName, fieldName))),
  );
}

describe('close a material request as done', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1476 TC1 closes a half issued request and frees the hold of the rest, with no movement', async () => {
    const held = await halfIssuedRequest();
    const movementsBefore = await countRows(movement);
    expect(await reservedAt(database, held.keyId)).toBe('2.000000');
    const body = closeBody(held.requestId);

    const { data: closed } = await close(body);

    expect(closed).toEqual({
      commandId: body.commandId,
      materialRequestId: held.requestId,
      state: 'closed',
      releasedReservationIds: [held.reservationId],
    });
    expect(await storedRequest(held.requestId)).toEqual({ state: 'closed', version: 2 });
    expect(await reservedAt(database, held.keyId)).toBe('0.000000');
    expect(await countRows(movement)).toBe(movementsBefore);
  });

  it('#1476 TC2 refuses a later issue against the closed request', async () => {
    const held = await halfIssuedRequest();
    await close(closeBody(held.requestId));

    await expect(issue(held, '1')).rejects.toMatchObject({
      refusalCode: materialRequestErrors.requestNotOpen.code,
    });
  });

  it('#1476 TC2 holds no more stock for the closed request', async () => {
    const held = await halfIssuedRequest();
    await close(closeBody(held.requestId));

    await expect(allocate(held.lineIds)).rejects.toMatchObject({
      refusalCode: materialRequestErrors.requestNotOpen.code,
    });
  });

  it('#1476 TC3 refuses a request that is already closed', async () => {
    const held = await halfIssuedRequest();
    await close(closeBody(held.requestId));

    await expect(close(closeBody(held.requestId, 2))).rejects.toMatchObject({
      refusalCode: materialRequestErrors.requestNotOpen.code,
    });
  });

  it('#1476 TC3 refuses a request that was cancelled', async () => {
    const held = await halfIssuedRequest();
    await executeCommand(
      await callerOf(clerk(), withCancel),
      cancelMaterialRequestCommand({ branchId: branchId() }),
      {
        commandId: uuidv7(),
        materialRequestId: held.requestId,
        expectedVersion: FIRST_VERSION,
        reasonCode: 'no_longer_needed',
      },
    );

    await expect(close(closeBody(held.requestId, 2))).rejects.toMatchObject({
      refusalCode: materialRequestErrors.requestNotOpen.code,
    });
    expect(await storedRequest(held.requestId)).toEqual({ state: 'cancelled', version: 2 });
  });

  it('#1476 TC4 refuses a stale version as a conflict and keeps the hold', async () => {
    const held = await halfIssuedRequest();

    await expect(close(closeBody(held.requestId, 7))).rejects.toMatchObject({
      code: 'WRITE-003',
      conflict: { version: FIRST_VERSION },
    });
    expect(await reservedAt(database, held.keyId)).toBe('2.000000');
  });

  it('#1476 TC5 returns the stored result when the same command is sent again', async () => {
    const held = await halfIssuedRequest();
    const body = closeBody(held.requestId);

    const first = await close(body);
    const again = await close(body);

    expect(again.data).toEqual(first.data);
    expect(await storedRequest(held.requestId)).toEqual({ state: 'closed', version: 2 });
  });

  it('#1476 TC6 hides the request from another tenant', async () => {
    const held = await halfIssuedRequest();
    const awayTenant = database.fixture.tenants[1];
    if (awayTenant === undefined) {
      throw new Error('The fixture needs a second tenant.');
    }

    await expect(
      executeCommand(
        await callerOf(awayTenant.users.corporate, withCancel),
        closeMaterialRequestCommand({ branchId: awayTenant.branches[0]?.id ?? '' }),
        closeBody(held.requestId),
      ),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(await storedRequest(held.requestId)).toEqual({ state: 'open', version: 1 });
  });

  it('#1476 TC7 records the close on the request and on the freed hold', async () => {
    const held = await halfIssuedRequest();
    await close(closeBody(held.requestId));

    expect(await recordedChanges(held.reservationId, 'release_reason')).toEqual([
      { before: null, after: 'request_closed' },
    ]);
    expect(await recordedChanges(held.requestId, 'state')).toContainEqual({
      before: 'open',
      after: 'closed',
    });
  });

  it('#1476 refuses a caller outside the branch', async () => {
    const held = await halfIssuedRequest();
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);

    await expect(
      executeCommand(
        await callerOf(otherBranchUser, withCancel),
        closing(),
        closeBody(held.requestId),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
  });

  it('#1476 does not find a request of another branch than the active one', async () => {
    const held = await halfIssuedRequest();

    await expect(
      executeCommand(
        await callerOf(clerk(), withCancel),
        closeMaterialRequestCommand({ branchId: branchId(1) }),
        closeBody(held.requestId),
      ),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('#1476 refuses a caller who may not cancel requests', async () => {
    const held = await halfIssuedRequest();

    await expect(close(closeBody(held.requestId), new Set())).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect(await storedRequest(held.requestId)).toEqual({ state: 'open', version: 1 });
  });
});
