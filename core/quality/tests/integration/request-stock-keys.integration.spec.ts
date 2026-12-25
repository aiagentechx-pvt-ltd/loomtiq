import { and, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { qualityStockKeyErrors } from '@loomtiq/contracts';
import {
  asUser,
  auditEntryProbe,
  defineAppendOnlyTenantIsolation,
  expectPostgres,
} from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { createInspectionRequestCommand } from '../../application/create-request';
import { insertInspectionRequest } from '../../infra/request-repository';
import {
  findStockKeysOfRequests,
  insertRequestStockKeys,
} from '../../infra/request-stock-key-repository';
import { inspectionRequest, inspectionRequestStockKey } from '../../infra/schema';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  home,
  itemId,
  ports,
  requestBody,
  stampFor,
  storageKeyId,
  unknownKeyId,
} from './request-fixtures';

const UNIT = 'MTR';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const INSUFFICIENT_PRIVILEGE = '42501';

function keyBody(stockKeyId: string, handlingUnitCode: string, value: string) {
  return { stockKeyId, handlingUnitCode, quantity: { value, unit: UNIT } };
}

/** Three keys, listed out of order, that add up to the lot of 120.5. */
function threeKeys() {
  const ids = [uuidv7(), uuidv7(), uuidv7()];
  const [high, middle, low] = ids.sort().reverse();
  if (high === undefined || middle === undefined || low === undefined) {
    throw new Error('three stock key ids were made');
  }
  return {
    sortedIds: [low, middle, high],
    stockKeys: [
      keyBody(middle, 'ROLL-2', '40.25'),
      keyBody(high, 'ROLL-3', '30.25'),
      keyBody(low, 'ROLL-1', '50'),
    ],
  };
}

function unitRequestBody(stockKeys: ReturnType<typeof threeKeys>['stockKeys']) {
  return requestBody({ stockKeyId: null, stockKeys });
}

defineAppendOnlyTenantIsolation({
  name: 'QUA-U2 TC7 quality.inspection_request_stock_key',
  schema: 'quality',
  table: 'inspection_request_stock_key',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const requestId = uuidv7();
    const owner = { requestId, branchId: branchOf(tenant, 0).id };
    await insertInspectionRequest(tx, stampFor(tenant), {
      id: requestId,
      branchId: owner.branchId,
      number: 'KEY-1',
      kind: 'incoming',
      source: 'manual',
      itemId,
      lotCode: 'LOT',
      lotValue: '1',
      lotUnit: UNIT,
      priority: 'normal',
      state: 'ready',
    });
    await insertRequestStockKeys(tx, stampFor(tenant), {
      ...owner,
      keys: [
        {
          stockKeyId: 'key-1',
          handlingUnitCode: 'ROLL-1',
          quantityValue: '1',
          quantityUnit: UNIT,
          lotCode: null,
        },
      ],
    });
    const [row] = await tx
      .select({ id: inspectionRequestStockKey.id })
      .from(inspectionRequestStockKey)
      .where(eq(inspectionRequestStockKey.requestId, requestId));
    if (!row) {
      throw new Error('the stock key row was not stored');
    }
    return row.id;
  },
  readById: async (tx, id) =>
    (
      await tx.select().from(inspectionRequestStockKey).where(eq(inspectionRequestStockKey.id, id))
    )[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx
      .update(inspectionRequestStockKey)
      .set({ handlingUnitCode: 'changed' })
      .where(eq(inspectionRequestStockKey.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    const requestId = uuidv7();
    const owner = { requestId, branchId: branchOf(victim, 0).id };
    await insertInspectionRequest(tx, stampFor(victim), {
      id: requestId,
      branchId: owner.branchId,
      number: 'KEY-2',
      kind: 'incoming',
      source: 'manual',
      itemId,
      lotCode: 'LOT',
      lotValue: '1',
      lotUnit: UNIT,
      priority: 'normal',
      state: 'ready',
    });
    await insertRequestStockKeys(tx, stampFor(victim), {
      ...owner,
      keys: [
        {
          stockKeyId: 'key-2',
          handlingUnitCode: 'ROLL-2',
          quantityValue: '1',
          quantityUnit: UNIT,
          lotCode: null,
        },
      ],
    });
  },
});

describe('inspection request stock keys', () => {
  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
  });

  const clerk = () => home().users.corporate;

  const storedKeys = () =>
    asUser(database, clerk(), (tx) => tx.select().from(inspectionRequestStockKey));
  const storedRequests = () =>
    asUser(database, clerk(), (tx) => tx.select().from(inspectionRequest));

  /** The fields audited on the request's insert row, as name to after value. */
  async function insertedFields(requestId: string) {
    const rows = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entityId, requestId),
            eq(auditEntryProbe.entity, 'inspection_request'),
            eq(auditEntryProbe.action, 'insert'),
          ),
        ),
    );
    return Object.fromEntries(rows.map((row) => [row.fieldName, row.afterValue]));
  }

  it('QUA-U2 TC1 stores one request with no stock key and one row per stock key, in key order', async () => {
    const { sortedIds, stockKeys } = threeKeys();
    const { data: created } = await create(clerk(), unitRequestBody(stockKeys));

    const requests = await storedRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      id: created.requestId,
      number: 'INSP-00001',
      stockKeyId: null,
      state: 'ready',
    });
    const rows = await storedKeys();
    expect(rows.map((row) => row.stockKeyId)).toEqual(sortedIds);
    expect(rows.map((row) => [row.handlingUnitCode, row.quantityValue, row.quantityUnit])).toEqual([
      ['ROLL-1', '50.000000', UNIT],
      ['ROLL-2', '40.250000', UNIT],
      ['ROLL-3', '30.250000', UNIT],
    ]);
    const byRequest = await asUser(database, clerk(), (tx) =>
      findStockKeysOfRequests(tx, [created.requestId, uuidv7()]),
    );
    expect(await insertedFields(created.requestId)).toMatchObject({ stock_key_count: '3' });
    expect([...byRequest.keys()]).toEqual([created.requestId]);
    expect(byRequest.get(created.requestId)?.map((key) => key.stockKeyId)).toEqual(sortedIds);
  });

  it.each([
    ['every key is in a quality place', null, 'ready'],
    ['one key is in storage', storageKeyId, 'requested'],
    ['one key is unknown to inventory', unknownKeyId, 'requested'],
  ])('QUA-U2 TC2 starts a request where %s as %s', async (_name, replacedKeyId, expected) => {
    const { stockKeys } = threeKeys();
    const keys = stockKeys.map((key, index) =>
      index === 0 && replacedKeyId !== null ? { ...key, stockKeyId: replacedKeyId } : key,
    );
    const { data: created } = await create(clerk(), unitRequestBody(keys));
    expect(created.state).toBe(expected);
    expect((await storedRequests())[0]?.state).toBe(expected);
  });

  it('QUA-U2 TC3 refuses keys that do not add up and leaves no row and no number used', async () => {
    const { stockKeys } = threeKeys();
    const short = stockKeys.map((key, index) =>
      index === 0 ? { ...key, quantity: { value: '40', unit: UNIT } } : key,
    );
    await expect(create(clerk(), unitRequestBody(short))).rejects.toMatchObject({
      fields: [{ field: 'stockKeys', message: qualityStockKeyErrors.doNotAddUp.message }],
    });
    expect(await storedRequests()).toHaveLength(0);
    expect(await storedKeys()).toHaveLength(0);
    const { data: next } = await create(clerk(), requestBody({ stockKeyId: null }));
    expect((await storedRequests())[0]).toMatchObject({ id: next.requestId, number: 'INSP-00001' });
  });

  it('QUA-U2 TC3 adds the keys exactly: 0.1 and 0.2 make a lot of 0.3', async () => {
    const stockKeys = [keyBody(uuidv7(), 'ROLL-1', '0.1'), keyBody(uuidv7(), 'ROLL-2', '0.2')];
    const lot = { ...requestBody().lot, quantity: { value: '0.3', unit: UNIT } };
    await create(clerk(), requestBody({ stockKeyId: null, stockKeys, lot }));
    expect(await storedKeys()).toHaveLength(2);
  });

  it('QUA-U2 TC3 refuses keys that do not add up before it asks for a number', async () => {
    // With no number series, a create that reached the numbering would fail on the series instead.
    await database.reset();
    const [first] = threeKeys().stockKeys;
    if (first === undefined) throw new Error('three stock keys were made');
    await expect(create(clerk(), unitRequestBody([first]))).rejects.toMatchObject({
      fields: [{ field: 'stockKeys', message: qualityStockKeyErrors.doNotAddUp.message }],
    });
  });

  it('QUA-U2 TC4 stores no key row for a request with one stock key', async () => {
    const { data: created } = await create(clerk(), requestBody());
    expect(await storedRequests()).toHaveLength(1);
    expect(await storedKeys()).toHaveLength(0);
    expect(Object.keys(await insertedFields(created.requestId)).sort()).toEqual([
      'item_id',
      'lot_code',
      'number',
      'state',
      'write_outcome',
    ]);
  });

  it('QUA-U2 TC5 refuses a second request for the same line and leaves no key rows from it', async () => {
    const { stockKeys } = threeKeys();
    await create(clerk(), unitRequestBody(stockKeys));
    const other = threeKeys();
    await expect(create(clerk(), unitRequestBody(other.stockKeys))).rejects.toMatchObject({
      fields: [{ field: 'sourceDocument' }],
    });
    const rows = await storedKeys();
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.stockKeyId)).not.toContain(other.sortedIds[0]);
  });

  it('QUA-U2 TC6 returns the first result for a replay and refuses the same id with other keys', async () => {
    const { stockKeys } = threeKeys();
    const body = unitRequestBody(stockKeys);
    const first = await create(clerk(), body);
    const replay = await create(clerk(), body);
    expect(replay.data).toEqual(first.data);
    expect(await storedKeys()).toHaveLength(3);

    const changed = { ...body, stockKeys: threeKeys().stockKeys };
    await expect(create(clerk(), changed)).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await storedKeys()).toHaveLength(3);
  });

  it('QUA-U2 TC7 refuses to delete a key row', async () => {
    await create(clerk(), unitRequestBody(threeKeys().stockKeys));
    await expectPostgres(INSUFFICIENT_PRIVILEGE, () =>
      asUser(database, clerk(), (tx) => tx.delete(inspectionRequestStockKey)),
    );
    expect(await storedKeys()).toHaveLength(3);
  });

  it('QUA-U2 TC7 refuses a key row of another branch than its request, and a second row of one key', async () => {
    const { stockKeys, sortedIds } = threeKeys();
    const { data: created } = await create(clerk(), unitRequestBody(stockKeys));
    const addKey = (branchId: string, stockKeyId: string) => () =>
      asUser(database, clerk(), (tx) =>
        insertRequestStockKeys(tx, stampFor(home()), {
          requestId: created.requestId,
          branchId,
          keys: [
            {
              stockKeyId,
              handlingUnitCode: 'ROLL-9',
              quantityValue: '1',
              quantityUnit: UNIT,
              lotCode: null,
            },
          ],
        }),
      );
    await expectPostgres(FOREIGN_KEY_VIOLATION, addKey(branchOf(home(), 1).id, 'key-9'));
    await expectPostgres(
      UNIQUE_VIOLATION,
      addKey(branchOf(home(), 0).id, sortedIds[0] ?? 'missing'),
    );
  });

  it('QUA-U2 TC9 names the missing port when a host wires no lookupStockPlaces', async () => {
    const branch = branchOf(home(), 0);
    const { lookupStockPlaces: _omitted, ...withoutPlaces } = ports;
    const command = createInspectionRequestCommand({
      branchId: branch.id,
      companyId: branch.companyId,
      ports: withoutPlaces,
    });
    await expect(
      executeCommand(await callerOf(clerk()), command, unitRequestBody(threeKeys().stockKeys)),
    ).rejects.toThrow('needs the lookupStockPlaces port');
    expect(await storedRequests()).toHaveLength(0);
    expect(await storedKeys()).toHaveLength(0);
  });
});
