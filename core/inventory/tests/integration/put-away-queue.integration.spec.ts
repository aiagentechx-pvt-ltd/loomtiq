import { AuthError, assertPermission, PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import {
  putAwayQueueLimits,
  putAwayQueuePageSchema,
  type PutAwayBucket,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { inArray } from 'drizzle-orm';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { signedInWithBranch } from '../../api/request';
import { itemCopy } from '../../infra/schema';
import { readPutAwayQueue } from '../../application/read-put-away-queue';
import { permissions, stockView } from '../../domain/permissions';
import {
  changeStatusCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { nar, pallet, receiveAt, unitItem, unitPorts, type Parent } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  inventoryHttpController,
  inventoryHttpRequest,
  inventoryHttpRequestWithPermissions,
} from './inventory-http-fixture';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const readPorts = stockReadPorts();
const SMALL_PAGE = 2;
const LARGE_PAGE = 50;
const EXTRA_ROWS = 3;

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

function readQueue(query: Record<string, unknown>, user = clerk()) {
  return readPutAwayQueue(readerOf(user), readPorts, query);
}

async function plainItem(inspectionRequired = false): Promise<string> {
  const itemId = await seedItem({ unit: 'NAR' });
  if (inspectionRequired) {
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired,
    });
  }
  return itemId;
}

/** An item kept in handling units, maybe held for inspection. */
async function boxedItem(inspectionRequired = false): Promise<string> {
  const itemId = await unitItem();
  if (inspectionRequired) {
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired,
    });
  }
  return itemId;
}

function boxLine(itemId: string, toLocationId: string, box: { code: string; parent?: Parent }) {
  return {
    itemId,
    variantId: null,
    quantity: nar('10'),
    toLocationId,
    handlingUnit: { code: box.code, typeKey: 'type_box', parent: box.parent ?? null },
  };
}

/** Receives loose stock and returns its stock key id, which is its row key. */
async function receiveLoose(itemId: string, placeId: string, value = '10'): Promise<string> {
  const received = await receiveStockAt(itemId, placeId, qty(value, 'NAR'));
  const [line] = received.data.lines;
  if (line === undefined) {
    throw new Error('The receipt returned no line.');
  }
  return line.toStockKeyId;
}

function rowKeysOf(rows: readonly PutAwayQueueRow[]): string[] {
  return rows.map((row) => row.rowKey);
}

async function refusedWith(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (!(error instanceof WriteError)) {
      throw error;
    }
    return error;
  }
  throw new Error('expected WRITE-001');
}

describe('put-away queue read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('PUT-04 TC1 two nested units make one row with unitCount 2', async () => {
    const dock = await seedLocation('receiving');
    const itemId = await boxedItem();
    await receiveAt(0, [boxLine(itemId, dock, { code: 'B1', parent: pallet('P1') })]);
    const page = await readQueue({ bucket: 'released' });
    expect(putAwayQueuePageSchema.parse(page)).toEqual(page);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      kind: 'handling_unit',
      bucket: 'released',
      handlingUnit: { code: 'P1', typeKey: 'type_pallet' },
      unitCount: 2,
      location: { id: dock },
      contents: [{ item: { id: itemId }, lot: null, quantity: { value: '10', unit: 'NAR' } }],
      contentsMore: 0,
    });
  });

  it('PUT-04 TC2 a loose receiving row carries its on-hand quantity', async () => {
    const dock = await seedLocation('receiving');
    const itemId = await plainItem();
    const stockKeyId = await receiveLoose(itemId, dock, '7');
    await receiveLoose(itemId, dock, '3');
    const lotItemId = await seedItem({ unit: 'NAR' });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId: lotItemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    });
    await receiveAt(0, [
      {
        itemId: lotItemId,
        variantId: null,
        quantity: nar('4'),
        toLocationId: dock,
        lot: { code: 'LOT-1' },
      },
    ]);
    const page = await readQueue({ bucket: 'released' });
    expect(page.rows).toHaveLength(2);
    const loose = page.rows.find((row) => row.rowKey === stockKeyId);
    expect(loose).toMatchObject({
      kind: 'stock_line',
      stockKeyId,
      location: { id: dock },
      contents: [{ item: { id: itemId }, lot: null, quantity: { value: '10', unit: 'NAR' } }],
    });
    expect(Date.parse(loose?.lastMovementAt ?? '')).not.toBeNaN();
    const lotted = page.rows.find((row) => row.rowKey !== stockKeyId);
    expect(lotted?.contents).toMatchObject([
      { item: { id: lotItemId }, lot: { code: 'LOT-1' }, quantity: { value: '4', unit: 'NAR' } },
    ]);
  });

  it('PUT-04 TC3 to_inspection and qc_hold rows stay out of released', async () => {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('quality');
    const free = await receiveLoose(await plainItem(), dock);
    const inspecting = await receiveLoose(await plainItem(true), dock);
    const held = await receiveLoose(await plainItem(true), bay);
    const keysIn = async (bucket: PutAwayBucket) => rowKeysOf((await readQueue({ bucket })).rows);
    expect(await keysIn('released')).toEqual([free]);
    expect(await keysIn('to_inspection')).toEqual([inspecting]);
    expect(await keysIn('qc_hold')).toEqual([held]);
  });

  it('PUT-04 TC4 a mixed pallet is in the held bucket', async () => {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('quality');
    const free = await boxedItem();
    const inspected = await boxedItem(true);
    await receiveAt(0, [
      boxLine(free, dock, { code: 'B1', parent: pallet('P1') }),
      boxLine(inspected, dock, { code: 'B1', parent: pallet('P1') }),
      boxLine(free, bay, { code: 'B2', parent: pallet('P2') }),
      boxLine(inspected, bay, { code: 'B2', parent: pallet('P2') }),
    ]);
    const released = await readQueue({ bucket: 'released' });
    expect(released.rows).toEqual([]);
    const inspection = await readQueue({ bucket: 'to_inspection' });
    expect(inspection.rows).toHaveLength(1);
    expect(inspection.rows[0]).toMatchObject({
      handlingUnit: { code: 'P1' },
      contents: [{}, {}],
    });
    const hold = await readQueue({ bucket: 'qc_hold' });
    expect(hold.rows).toHaveLength(1);
    expect(hold.rows[0]).toMatchObject({ handlingUnit: { code: 'P2' }, contents: [{}, {}] });
  });

  it('PUT-04 TC4 a unit holding blocked stock is held, never released', async () => {
    const dock = await seedLocation('receiving');
    const free = await boxedItem();
    const rejected = await boxedItem(true);
    const received = await receiveAt(0, [
      boxLine(free, dock, { code: 'B1', parent: pallet('P1') }),
      boxLine(rejected, dock, { code: 'B1', parent: pallet('P1') }),
    ]);
    const heldKey = received.data.lines[1];
    if (heldKey === undefined) {
      throw new Error('The receipt returned no line for the inspected item.');
    }
    await runCommand(changeStatusCommand({ branchId: branchId(), ports: unitPorts }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'quality_reject',
      dispositionId: uuidv7(),
      lines: [
        {
          stockKeyId: heldKey.toStockKeyId,
          quantity: nar('10'),
          toStatus: 'blocked',
          toStatusReason: 'rejected',
        },
      ],
    });
    expect((await readQueue({ bucket: 'released' })).rows).toEqual([]);
    const held = await readQueue({ bucket: 'qc_hold' });
    expect(held.rows).toHaveLength(1);
    expect(held.rows[0]).toMatchObject({ handlingUnit: { code: 'P1' }, contents: [{}, {}] });
    expect(held.rows[0]?.contents.map((content) => content.item.id).sort()).toEqual(
      [free, rejected].sort(),
    );
  });

  it('PUT-04 TC5 paging returns each row once', async () => {
    const dock = await seedLocation('receiving');
    const firstItem = await boxedItem();
    const secondItem = await boxedItem();
    const firstLoose = await receiveLoose(await plainItem(), dock);
    await receiveAt(0, [
      boxLine(firstItem, dock, { code: 'B1', parent: pallet('P1') }),
      boxLine(secondItem, dock, { code: 'B1', parent: pallet('P1') }),
    ]);
    const secondLoose = await receiveLoose(await plainItem(), dock);
    const thirdLoose = await receiveLoose(await plainItem(), dock);
    const everything = await readQueue({ bucket: 'released', pageSize: LARGE_PAGE });
    expect(everything.rows).toHaveLength(4);
    expect(everything.nextPageToken).toBeNull();
    const seen: PutAwayQueueRow[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const page = await readQueue({
        bucket: 'released',
        pageSize: 1,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      seen.push(...page.rows);
      pageToken = page.nextPageToken ?? undefined;
      pages += 1;
    } while (pageToken !== undefined);
    expect(pages).toBe(4);
    expect(rowKeysOf(seen)).toEqual(rowKeysOf(everything.rows));
    expect(new Set(rowKeysOf(seen)).size).toBe(4);
    for (const looseKey of [firstLoose, secondLoose, thirdLoose]) {
      expect(rowKeysOf(seen)).toContain(looseKey);
    }
    const unitRow = seen.find((row) => row.kind === 'handling_unit');
    expect(unitRow?.contents.map((content) => content.item.id).sort()).toEqual(
      [firstItem, secondItem].sort(),
    );
    const badToken = await refusedWith(() =>
      readQueue({ bucket: 'released', pageToken: Buffer.from('nope').toString('base64url') }),
    );
    expect(badToken.code).toBe(WriteErrorCode.invalid);
    expect(badToken.fields?.map((field) => field.field)).toEqual(['pageToken']);
  });

  it('PUT-04 TC6 only rows in the caller scope are listed', async () => {
    const itemId = await plainItem();
    const boxed = await boxedItem();
    const dockOnFirst = await seedLocation('receiving', 0);
    const dockOnSecond = await seedLocation('receiving', 1);
    const onFirst = await receiveLoose(itemId, dockOnFirst);
    await receiveAt(1, [boxLine(boxed, dockOnSecond, { code: 'B1', parent: pallet('P1') })]);
    const keysFor = async (user = clerk()) =>
      rowKeysOf((await readQueue({ bucket: 'released' }, user)).rows);
    expect(await keysFor()).toHaveLength(2);
    expect(await keysFor(tenantBranchUser(homeTenant(database), 0))).toEqual([onFirst]);
    const second = await readQueue(
      { bucket: 'released' },
      tenantBranchUser(homeTenant(database), 1),
    );
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]).toMatchObject({ kind: 'handling_unit', handlingUnit: { code: 'P1' } });
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    expect((await readQueue({ bucket: 'released' }, otherTenant.users.corporate)).rows).toEqual([]);
  });

  it('PUT-04 TC7 counts show every bucket and ignore the search', async () => {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('quality');
    const free = await plainItem();
    await receiveLoose(free, dock);
    await receiveLoose(await plainItem(true), dock);
    await receiveLoose(await plainItem(true), dock);
    await receiveLoose(await plainItem(true), bay);
    const expected = { released: 1, to_inspection: 2, qc_hold: 1 };
    for (const bucket of ['released', 'to_inspection', 'qc_hold'] as const) {
      expect((await readQueue({ bucket })).counts).toEqual(expected);
    }
    const [released] = (await readQueue({ bucket: 'released' })).rows;
    const code = released?.contents[0]?.item.code ?? '';
    const found = await readQueue({ bucket: 'released', search: code.toLowerCase() });
    expect(found.rows).toHaveLength(1);
    expect(found.counts).toEqual(expected);
    const none = await readQueue({ bucket: 'to_inspection', search: code });
    expect(none.rows).toEqual([]);
    expect(none.counts).toEqual(expected);
  });

  it('PUT-04 TC8 a caller without stockView is refused with 403', async () => {
    const dock = await seedLocation('receiving');
    await receiveLoose(await plainItem(), dock);
    const refuse = async (request: ReturnType<typeof inventoryHttpRequest>) => {
      const principal = signedInWithBranch(request);
      assertPermission({
        catalogue,
        granted: principal.permissions,
        permission: permissionKey(stockView),
        auth: principal.auth,
        scope: await database.resolver.resolve(principal.auth),
      });
    };
    const withoutView = inventoryHttpRequestWithPermissions(branchId(), new Set());
    const error = await refuse(withoutView).then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({ status: 403, code: 'AUTH-005' });
    const withView = inventoryHttpRequestWithPermissions(
      branchId(),
      new Set([permissionKey(stockView)]),
    );
    await expect(refuse(withView)).resolves.toBeUndefined();
    const body = await inventoryHttpController(database).putAwayQueue(withView, {
      bucket: 'released',
    });
    expect(putAwayQueuePageSchema.parse(body.data).rows).toHaveLength(1);
  });

  it('PUT-04 TC9 contents holds three entries and the rest are counted', async () => {
    const dock = await seedLocation('receiving');
    const items: string[] = [];
    for (let index = 0; index < putAwayQueueLimits.contentsMax + 2; index += 1) {
      items.push(await boxedItem());
    }
    await receiveAt(
      0,
      items.map((itemId) => boxLine(itemId, dock, { code: 'B1' })),
    );
    const stored = await asUser(database, clerk(), (tx) =>
      tx.select({ code: itemCopy.code }).from(itemCopy).where(inArray(itemCopy.id, items)),
    );
    const allCodes = stored.map((item) => item.code);
    const page = await readQueue({ bucket: 'released' });
    expect(page.rows).toHaveLength(1);
    const [row] = page.rows;
    expect(row?.contents).toHaveLength(putAwayQueueLimits.contentsMax);
    expect(row?.contentsMore).toBe(2);
    const shown = row?.contents.map((content) => content.item.code) ?? [];
    expect(shown).toEqual(allCodes.sort().slice(0, putAwayQueueLimits.contentsMax));
  });

  it('PUT-04 TC10 the statement count stays flat as rows and page size grow', async () => {
    const dock = await seedLocation('receiving');
    const boxed = await boxedItem();
    const seedRows = async (first: number) => {
      for (let index = first; index < first + EXTRA_ROWS; index += 1) {
        await receiveLoose(await plainItem(), dock);
        await receiveAt(0, [
          boxLine(boxed, dock, { code: `B${index}`, parent: pallet(`P${index}`) }),
        ]);
      }
    };
    await seedRows(0);
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (pageSize: number) => {
        const before = counting.statements();
        await readPutAwayQueue(counting.reader, readPorts, { bucket: 'released', pageSize });
        return counting.statements() - before;
      };
      await statementsOf(LARGE_PAGE);
      const small = await statementsOf(SMALL_PAGE);
      const large = await statementsOf(LARGE_PAGE);
      expect(large).toBe(small);
      await seedRows(EXTRA_ROWS);
      expect(await statementsOf(LARGE_PAGE)).toBe(large);
    } finally {
      await counting.end();
    }
  });
});
