import { worklistPageSchema, type WorklistQuery } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { readRequest } from '../../application/read-request';
import type { StockPlace } from '../../application/ports';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { insertInspectionRequest } from '../../infra/request-repository';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  database,
  fakeStatusPort,
  home,
  itemId,
  ports,
  requestBody,
  stampFor,
  unknownKeyId,
} from './request-fixtures';

const KEYS_PER_REQUEST = 3;
const MANY_REQUESTS = 20;

function placeAt(locationId: string, code: string): StockPlace {
  return { locationId, code, name: 'Inspection area', locationType: 'quality' };
}

describe('inspection worklist', () => {
  const clerk = () => home().users.corporate;
  const branchId = () => branchOf(home(), 0).id;

  function reader(): QualityReader {
    const user = clerk();
    return {
      db: database.app,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      resolver: database.resolver,
      branchId: branchId(),
      ports,
    };
  }

  function readPage(query: Partial<WorklistQuery> = {}) {
    return readWorklist(reader(), query);
  }

  async function addRequest(line: string, lotCode: string, stockKeyId: string | null = uuidv7()) {
    const body = requestBody({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: line },
      lot: { lotCode, quantity: { value: '10', unit: 'MTR' }, units: [] },
      stockKeyId,
    });
    const { data: created } = await create(clerk(), body);
    return created.requestId;
  }

  /** A request made of three handling units that add up to the default lot of 120.5. */
  async function addUnitRequest(
    line: string,
    stockKeyIds: readonly string[] = [uuidv7(), uuidv7(), uuidv7()],
  ) {
    const quantities = ['40.25', '30.25', '50'];
    const stockKeys = stockKeyIds.map((stockKeyId, index) => ({
      stockKeyId,
      handlingUnitCode: `ROLL-${line}-${index + 1}`,
      quantity: { value: quantities[index] ?? '0', unit: 'MTR' },
    }));
    const body = requestBody({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: line },
      stockKeyId: null,
      stockKeys,
    });
    const { data: created } = await create(clerk(), body);
    return created.requestId;
  }

  /** A request made of one unit for each lot code, ten metres each. */
  async function addRequestOfLots(line: string, lotCodes: readonly string[]) {
    const body = requestBody({
      sourceDocument: { module: 'purchasing', type: 'goods_receipt', id: 'GR-1', lineId: line },
      stockKeyId: null,
      stockKeys: lotCodes.map((lotCode, index) => ({
        stockKeyId: uuidv7(),
        handlingUnitCode: `UNIT-${line}-${index + 1}`,
        lotCode,
        quantity: { value: '10', unit: 'MTR' },
      })),
      lot: {
        lotCode: new Set(lotCodes).size === 1 ? (lotCodes[0] ?? '') : `GR-1-${line}`,
        quantity: { value: String(lotCodes.length * 10), unit: 'MTR' },
        units: [],
      },
    });
    const { data: created } = await create(clerk(), body);
    return created.requestId;
  }

  function readerWithPlaces(placeOfKey: (stockKeyId: string) => StockPlace | undefined) {
    const calls: (readonly string[])[] = [];
    const withPlaces: QualityReader = {
      ...reader(),
      ports: {
        ...ports,
        lookupStockPlaces: async (_tx, stockKeyIds) => {
          calls.push(stockKeyIds);
          return new Map(
            stockKeyIds.flatMap((stockKeyId) => {
              const place = placeOfKey(stockKeyId);
              return place ? [[stockKeyId, place] as const] : [];
            }),
          );
        },
      },
    };
    return { withPlaces, calls };
  }

  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(async () => {
    await database.reset();
    const tenant = home();
    await createSeries(tenant.users.corporate, branchOf(tenant, 0).companyId);
  });

  it('QA-T03 TC7 follows the filters, counts every state and pages through the rows once', async () => {
    const firstId = await addRequest('L-1', 'LOT-A');
    await addRequest('L-2', 'LOT-B');
    await addRequest('L-3', 'LOT-C');
    const status = fakeStatusPort();
    const command = decideDispositionCommand({
      branchId: branchId(),
      companyId: branchOf(home(), 0).companyId,
      ports: status,
    });
    await executeCommand(await callerOf(clerk()), command, {
      commandId: uuidv7(),
      requestId: firstId,
      expectedRequestVersion: 1,
      action: 'release',
    });
    await asUser(database, clerk(), (tx) =>
      insertInspectionRequest(tx, stampFor(home()), {
        id: uuidv7(),
        branchId: branchOf(home(), 1).id,
        number: 'OTHER-1',
        kind: 'incoming',
        source: 'manual',
        itemId,
        lotCode: 'LOT-OTHER',
        lotValue: '1',
        lotUnit: 'MTR',
        priority: 'normal',
        state: 'ready',
      }),
    );

    const all = worklistPageSchema.parse(await readPage());
    expect(all.rows).toHaveLength(3);
    const ready = worklistPageSchema.parse(await readPage({ state: 'ready' }));
    expect(ready.rows).toHaveLength(2);
    expect(
      Object.fromEntries(ready.countsByState.map((entry) => [entry.state, entry.count])),
    ).toMatchObject({
      ready: 2,
      decided: 1,
      cancelled: 0,
    });
    expect((await readPage({ search: 'INSP-00002' })).rows.map((row) => row.lot.code)).toEqual([
      'LOT-B',
    ]);
    expect((await readPage({ search: 'lot-c' })).rows).toHaveLength(1);

    const seen: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await readPage({ pageSize: 1, ...(pageToken ? { pageToken } : {}) });
      seen.push(...page.rows.map((row) => row.requestId));
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  it('INS-T05 TC7 shows where each lot is, with one lookup for the page', async () => {
    const firstKey = uuidv7();
    const secondKey = uuidv7();
    await addRequest('L-1', 'LOT-A', firstKey);
    await addRequest('L-2', 'LOT-B', secondKey);
    await addRequest('L-3', 'LOT-C', null);
    const places = new Map(
      [firstKey, secondKey].map((key, index) => [
        key,
        {
          locationId: uuidv7(),
          code: `INS-0${index + 1}`,
          name: 'Inspection area',
          locationType: 'quality',
        },
      ]),
    );
    const lookups: (readonly string[])[] = [];
    const withPlaces: QualityReader = {
      ...reader(),
      ports: {
        ...ports,
        lookupStockPlaces: async (_tx, stockKeyIds) => {
          lookups.push(stockKeyIds);
          return places;
        },
      },
    };
    const page = worklistPageSchema.parse(await readWorklist(withPlaces, {}));
    expect(lookups).toHaveLength(1);
    expect([...(lookups[0] ?? [])].sort()).toEqual([firstKey, secondKey].sort());
    const placeByLot = Object.fromEntries(page.rows.map((row) => [row.lot.code, row.place]));
    expect(placeByLot).toEqual({
      'LOT-A': {
        locationId: places.get(firstKey)?.locationId,
        code: 'INS-01',
        name: 'Inspection area',
      },
      'LOT-B': {
        locationId: places.get(secondKey)?.locationId,
        code: 'INS-02',
        name: 'Inspection area',
      },
      'LOT-C': null,
    });
    const withoutPlaces: QualityReader = {
      ...reader(),
      ports: { ...ports, lookupStockPlaces: undefined },
    };
    const withoutPort = worklistPageSchema.parse(await readWorklist(withoutPlaces, {}));
    for (const row of withoutPort.rows) {
      expect(row).not.toHaveProperty('place');
    }
  });

  it('QA-T03 TC8 reads one request, and an unknown id is not found', async () => {
    const requestId = await addRequest('L-1', 'LOT-A');
    const row = await readRequest(reader(), requestId);
    expect(row).toMatchObject({ requestId, number: 'INSP-00001', state: 'ready', version: 1 });
    await expect(readRequest(reader(), uuidv7())).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('QUA-U4 TC1 gives a request of three keys in one place its unit count and that place', async () => {
    const keyIds = [uuidv7(), uuidv7(), uuidv7()];
    const requestId = await addUnitRequest('L-1', keyIds);
    const shared = placeAt(uuidv7(), 'INS-01');
    const { withPlaces, calls } = readerWithPlaces(() => shared);
    const page = worklistPageSchema.parse(await readWorklist(withPlaces, {}));
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      requestId,
      unitCount: KEYS_PER_REQUEST,
      place: { locationId: shared.locationId, code: 'INS-01', name: 'Inspection area' },
    });
    expect(calls).toHaveLength(1);
    expect([...(calls[0] ?? [])].sort()).toEqual([...keyIds].sort());
  });

  it('#1643 TC6 lists every lot of a request with its quantity and units, on the worklist and on the request', async () => {
    const requestId = await addRequestOfLots('L-1', ['LOT-B', 'LOT-A', 'LOT-B']);

    const page = worklistPageSchema.parse(await readPage());
    const row = await readRequest(reader(), requestId);

    const lots = [
      { code: 'LOT-A', quantity: { value: '10', unit: 'MTR' }, handlingUnitCodes: ['UNIT-L-1-2'] },
      {
        code: 'LOT-B',
        quantity: { value: '20', unit: 'MTR' },
        handlingUnitCodes: ['UNIT-L-1-1', 'UNIT-L-1-3'],
      },
    ];
    expect(page.rows[0]?.lots).toEqual(lots);
    expect(row.lots).toEqual(lots);
  });

  it('#1643 TC2 lists no lots for a request whose units are all of one lot', async () => {
    await addRequestOfLots('L-1', ['LOT-A', 'LOT-A']);

    const page = worklistPageSchema.parse(await readPage());

    expect(page.rows[0]).toMatchObject({ lot: { code: 'LOT-A' } });
    expect(page.rows[0]).not.toHaveProperty('lots');
  });

  it('#1643 TC6 finds a request once by any of its lots, and counts it once', async () => {
    const requestId = await addRequestOfLots('L-1', ['LOT-A', 'LOT-B', 'LOT-B']);
    await addRequestOfLots('L-2', ['LOT-C', 'LOT-D']);

    const page = worklistPageSchema.parse(await readPage({ search: 'lot-b' }));

    expect(page.rows.map((row) => row.requestId)).toEqual([requestId]);
    expect(page.countsByState.reduce((total, { count }) => total + count, 0)).toBe(1);
  });

  it.each([
    { name: 'two places', spread: true, unknown: false },
    { name: 'one key unknown to inventory', spread: false, unknown: true },
  ])(
    'QUA-U4 TC2 leaves the place null with $name and still gives the unit count',
    async (found) => {
      const keyIds = [uuidv7(), uuidv7(), found.unknown ? unknownKeyId : uuidv7()];
      await addUnitRequest('L-1', keyIds);
      const shared = uuidv7();
      const { withPlaces } = readerWithPlaces((stockKeyId) => {
        if (stockKeyId === unknownKeyId) {
          return undefined;
        }
        const isSecond = found.spread && stockKeyId === keyIds[1];
        return placeAt(isSecond ? uuidv7() : shared, 'INS-01');
      });
      const page = worklistPageSchema.parse(await readWorklist(withPlaces, {}));
      expect(page.rows[0]).toMatchObject({ unitCount: KEYS_PER_REQUEST, place: null });
    },
  );

  it('QUA-U4 TC3 leaves unitCount off a request of one key and of none', async () => {
    const oneKey = uuidv7();
    await addRequest('L-1', 'LOT-A', oneKey);
    await addRequest('L-2', 'LOT-B', null);
    const shared = placeAt(uuidv7(), 'INS-01');
    const { withPlaces } = readerWithPlaces((stockKeyId) =>
      stockKeyId === oneKey ? shared : undefined,
    );
    const page = worklistPageSchema.parse(await readWorklist(withPlaces, {}));
    const byLot = Object.fromEntries(page.rows.map((row) => [row.lot.code, row]));
    expect(byLot['LOT-A']).not.toHaveProperty('unitCount');
    expect(byLot['LOT-A']?.place).toMatchObject({ code: 'INS-01' });
    expect(byLot['LOT-B']).not.toHaveProperty('unitCount');
    expect(byLot['LOT-B']?.place).toBeNull();
    await addUnitRequest('L-3');
    const withoutPort = worklistPageSchema.parse(
      await readWorklist({ ...reader(), ports: { ...ports, lookupStockPlaces: undefined } }, {}),
    );
    expect(withoutPort.rows.map((row) => row.unitCount).filter(Boolean)).toEqual([
      KEYS_PER_REQUEST,
    ]);
    for (const row of withoutPort.rows) {
      expect(row).not.toHaveProperty('place');
    }
  });

  it('QUA-U4 TC4 reads a page of twenty unit requests with the statements and place calls of a page of one', async () => {
    for (let index = 1; index <= MANY_REQUESTS; index += 1) {
      await addUnitRequest(`L-${index}`);
    }
    const shared = placeAt(uuidv7(), 'INS-01');
    const { withPlaces, calls } = readerWithPlaces(() => shared);
    const countingReader: QualityReader = { ...withPlaces, db: counting.db };
    async function measure(pageSize: number) {
      calls.length = 0;
      counting.reset();
      const page = worklistPageSchema.parse(await readWorklist(countingReader, { pageSize }));
      expect(page.rows).toHaveLength(pageSize);
      for (const row of page.rows) {
        expect(row.unitCount).toBe(KEYS_PER_REQUEST);
      }
      return { statements: counting.statements(), placeCalls: calls.length };
    }
    const one = await measure(1);
    const many = await measure(MANY_REQUESTS);
    expect(one.placeCalls).toBe(1);
    expect(many).toEqual(one);
  });

  it('QUA-U4 TC5 reads one unit request with the same fields, and an unknown id is not found', async () => {
    const requestId = await addUnitRequest('L-1');
    const shared = placeAt(uuidv7(), 'INS-01');
    const { withPlaces } = readerWithPlaces(() => shared);
    const row = await readRequest(withPlaces, requestId);
    const [listed] = (await readWorklist(withPlaces, {})).rows;
    expect(row).toMatchObject({
      requestId,
      unitCount: KEYS_PER_REQUEST,
      place: { code: 'INS-01' },
    });
    expect(row).toEqual(listed);
    await expect(readRequest(withPlaces, uuidv7())).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('#1006 TC6 a goods-receipt row carries the receipt and a manual row has none', async () => {
    const goodsReceiptId = await addRequest('L-1', 'LOT-A');
    const { data: manual } = await create(
      clerk(),
      requestBody({ source: 'manual', sourceDocument: null, kind: 'ad_hoc' }),
    );
    const page = worklistPageSchema.parse(await readPage());
    const goodsReceiptRow = page.rows.find((row) => row.requestId === goodsReceiptId);
    const manualRow = page.rows.find((row) => row.requestId === manual.requestId);
    expect(goodsReceiptRow?.receipt).toEqual({
      module: 'purchasing',
      type: 'goods_receipt',
      id: 'GR-1',
    });
    expect(manualRow).toBeDefined();
    expect(manualRow).not.toHaveProperty('receipt');
  });

  it('#1006 TC7 the receipt filter returns only that receipt, across pages of two', async () => {
    await addRequest('L-1', 'LOT-A');
    await addRequest('L-2', 'LOT-B');
    await addRequest('L-3', 'LOT-C');
    await create(
      clerk(),
      requestBody({
        sourceDocument: {
          module: 'purchasing',
          type: 'goods_receipt',
          id: 'GR-OTHER',
          lineId: 'L-9',
        },
        lot: { lotCode: 'LOT-OTHER', quantity: { value: '10', unit: 'MTR' }, units: [] },
      }),
    );
    const { data: otherType } = await create(
      clerk(),
      requestBody({
        sourceDocument: {
          module: 'purchasing',
          type: 'asn',
          id: 'GR-1',
          lineId: 'L-10',
        },
        lot: { lotCode: 'LOT-ASN', quantity: { value: '10', unit: 'MTR' }, units: [] },
      }),
    );
    const receipt = { module: 'purchasing', type: 'goods_receipt', id: 'GR-1' };
    const seen: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = worklistPageSchema.parse(
        await readPage({
          receiptModule: receipt.module,
          receiptType: receipt.type,
          receiptId: receipt.id,
          pageSize: 2,
          ...(pageToken ? { pageToken } : {}),
        }),
      );
      expect(page.rows.length).toBeLessThanOrEqual(2);
      for (const row of page.rows) {
        expect(row.receipt).toEqual(receipt);
        seen.push(row.requestId);
      }
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
    expect(seen).not.toContain(otherType.requestId);
  });
});
