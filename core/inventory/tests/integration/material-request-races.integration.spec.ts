import { and, eq } from 'drizzle-orm';
import { jsonb, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  cancelMaterialRequestCommand,
  issueAgainstRequestCommand,
} from '../../index';
import { materialRequest } from '../../infra/material-request-schema';
import { findReservationsOfLine } from '../../infra/reservation-repository';
import {
  allocate,
  allocationPorts,
  raise,
  receive,
  reservedAt as reservedAtKey,
} from './allocation-fixtures';
import {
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

const withAllocation = new Set(['inventory.allocation.save']);
const withCancel = new Set(['inventory.material-request.cancel']);
const withIssue = new Set(['inventory.issue-production.save']);

const auditProbe = pgSchema('audit').table('audit_entry', {
  entityId: uuid('entity_id').notNull(),
  entity: text('entity').notNull(),
  action: text('action').notNull(),
  fieldName: text('field_name').notNull(),
  afterValue: jsonb('after_value'),
});

/** Each call opens its own connection, so two calls made together really overlap. */
async function allocateAs(requestLineIds: readonly string[]) {
  return executeCommand(
    await callerOf(clerk(), withAllocation),
    allocateCommand({ branchId: branchId(), ports: allocationPorts }),
    { commandId: uuidv7(), businessDate: '2026-12-11', requestLineIds },
  );
}

async function cancelAs(materialRequestId: string) {
  return executeCommand(
    await callerOf(clerk(), withCancel),
    cancelMaterialRequestCommand({ branchId: branchId() }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-11',
      materialRequestId,
      expectedVersion: 1,
      reasonCode: 'no_longer_needed',
    },
  );
}

async function issueAs(materialRequestId: string, reservationId: string, value: string) {
  return executeCommand(
    await callerOf(clerk(), withIssue),
    issueAgainstRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-11',
      materialRequestId,
      lines: [{ reservationId, quantity: { value, unit: 'KGM' } }],
    },
  );
}

async function reservedAt(stockKeyId: string) {
  return reservedAtKey(database, stockKeyId);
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

async function reservationsOfLine(requestLineId: string) {
  return asUser(database, clerk(), (tx) => findReservationsOfLine(tx, requestLineId));
}

/** The state changes recorded on the request row itself, not on its lines or holds. */
async function requestStateAudits(requestId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ afterValue: auditProbe.afterValue })
      .from(auditProbe)
      .where(
        and(
          eq(auditProbe.entityId, requestId),
          eq(auditProbe.entity, 'material_request'),
          eq(auditProbe.action, 'update'),
          eq(auditProbe.fieldName, 'state'),
        ),
      ),
  );
}

/** A two-line request with both lines held; returns each line's reservation. */
async function twoHeldLines(firstValue: string, secondValue: string) {
  const firstItem = await seedItem({ unit: 'KGM' });
  const secondItem = await seedItem({ unit: 'KGM' });
  await receive(firstItem, '10');
  await receive(secondItem, '10');
  const raised = await raise([
    { itemId: firstItem, value: firstValue },
    { itemId: secondItem, value: secondValue },
  ]);
  await allocate(raised.lineIds);
  const [first = [], second = []] = await Promise.all(raised.lineIds.map(reservationsOfLine));
  return { requestId: raised.requestId, first: first[0]?.id ?? '', second: second[0]?.id ?? '' };
}

describe('MRI-T22 request locking', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T22 TC1 holds a line once when two allocations of it run at the same time', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '200');
    const raised = await raise([{ itemId, value: '80' }]);

    await Promise.allSettled([allocateAs(raised.lineIds), allocateAs(raised.lineIds)]);

    const [lineId = ''] = raised.lineIds;
    expect(await reservationsOfLine(lineId)).toEqual([
      expect.objectContaining({ reservedBase: '80.000000' }),
    ]);
    expect(await reservedAt(keyId)).toBe('80.000000');
  });

  it('MRI-T22 TC2 never leaves a cancelled request holding stock when an allocation races the cancel', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const raised = await raise([{ itemId, value: '4' }]);

    await Promise.allSettled([allocateAs(raised.lineIds), cancelAs(raised.requestId)]);

    const state = await stateOf(raised.requestId);
    expect(['cancelled', 'open']).toContain(state);
    const heldWhenOpen = state === 'cancelled' ? '0.000000' : '4.000000';
    expect(await reservedAt(keyId)).toBe(heldWhenOpen);
  });

  it('MRI-T22 TC3 closes a request whose two lines are issued at the same time', async () => {
    const held = await twoHeldLines('3', '2');

    const outcomes = await Promise.allSettled([
      issueAs(held.requestId, held.first, '3'),
      issueAs(held.requestId, held.second, '2'),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await stateOf(held.requestId)).toBe('closed');
  });

  it('MRI-T22 TC4 audits the request row only when an issue closes it', async () => {
    const held = await twoHeldLines('3', '2');

    await issueAs(held.requestId, held.first, '3');
    expect(await requestStateAudits(held.requestId)).toEqual([]);

    await issueAs(held.requestId, held.second, '2');
    expect(await requestStateAudits(held.requestId)).toEqual([
      expect.objectContaining({ afterValue: 'closed' }),
    ]);
  });
});
