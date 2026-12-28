import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import {
  holdReasonPaths,
  inventoryReadPaths,
  movementReadPaths,
  type HandlingUnitView,
  type LedgerPage,
  type MovementPage,
  type MovementView,
  type NearlyFullPlaces,
  type PickOrder,
  type PlaceRack,
  type PutAwayQueuePage,
  type ScanResult,
  type StockLine,
  type StockPage,
  type StockStateLabels,
  type StockSummary,
} from '@loomtiq/contracts';
import { httpInventoryReadApi, listLocations } from './http-inventory-read-api';

const sampleId = '0199b2a0-7c31-7abc-8def-000000000001';

const labels: StockStateLabels = {
  states: [{ key: 'available', label: 'Available', tone: 'teal', order: 0 }],
};

const summary: StockSummary = {
  rows: [{ stateKey: 'available', quantity: { value: '1', unit: 'NAR' }, stockLineCount: 1 }],
};

const line: StockLine = {
  stockKeyId: sampleId,
  item: { id: sampleId, code: 'ITEM-1', name: 'Sample item' },
  variant: null,
  location: { id: sampleId, code: 'BIN-1', type: 'storage', path: 'BIN-1' },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '1', unit: 'NAR' },
  reserved: { value: '0', unit: 'NAR' },
  availableToPromise: { value: '1', unit: 'NAR' },
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-12-02T10:00:00.000Z',
};

const page: StockPage = { rows: [line], nextPageToken: null };

const ledger: LedgerPage = {
  rows: [
    {
      movementId: sampleId,
      lineId: sampleId,
      movementType: 'receipt',
      postedAt: '2026-12-02T10:00:00.000Z',
      businessDate: '2026-12-02',
      from: { locationId: sampleId, code: 'SUP', status: 'available' },
      to: { locationId: sampleId, code: 'BIN-1', status: 'available' },
      quantity: { value: '1', unit: 'NAR' },
      baseQuantity: { value: '1', unit: 'NAR' },
      reasonCode: null,
      sourceDocument: null,
      postedBy: { id: sampleId, name: 'clerk@example.com' },
      reversalOf: null,
    },
  ],
  nextPageToken: null,
};

const movementSummary: MovementPage['rows'][number] = {
  movementId: sampleId,
  movementType: 'receipt',
  postedAt: '2026-12-02T10:00:00.000Z',
  businessDate: '2026-12-02',
  postedBy: { id: sampleId, name: 'clerk@example.com' },
  reasonCode: null,
  sourceDocument: null,
  reversalOf: null,
  lineCount: 1,
};

const movementView: MovementView = {
  ...movementSummary,
  note: null,
  nextPageToken: 'next',
  lines: [
    {
      lineId: sampleId,
      lineNumber: 1,
      item: { id: sampleId, code: 'ITEM-1', name: 'Sample item' },
      variant: null,
      from: { locationId: sampleId, code: 'SUP', status: 'available' },
      to: { locationId: sampleId, code: 'BIN-1', status: 'available' },
      quantity: { value: '1', unit: 'NAR' },
      baseQuantity: { value: '1', unit: 'NAR' },
    },
  ],
};

const putAwayPage: PutAwayQueuePage = {
  rows: [
    {
      kind: 'handling_unit',
      rowKey: 'handling_unit:1',
      bucket: 'released',
      location: { id: sampleId, code: 'RCV-1', path: 'Receiving / RCV-1' },
      contents: [
        {
          item: { id: sampleId, code: 'ITEM-1', name: 'Sample item' },
          lot: { id: sampleId, code: 'LOT-1' },
          quantity: { value: '12.500000', unit: 'NAR' },
        },
      ],
      contentsMore: 0,
      lastMovementAt: '2026-12-02T10:00:00.000Z',
      handlingUnit: { id: sampleId, code: 'PAL-1', typeKey: 'pallet' },
      unitCount: 1,
    },
  ],
  nextPageToken: 'more',
  counts: { released: 1, to_inspection: 0, qc_hold: 0 },
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function envelope(payload: unknown) {
  return { ['data']: payload };
}

describe('http inventory read api', () => {
  it('INV-T17 TC6 calls the contract paths and returns parsed data', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl
      .mockResolvedValueOnce(reply(envelope(labels)))
      .mockResolvedValueOnce(reply(envelope(summary)))
      .mockResolvedValueOnce(reply(envelope(page)))
      .mockResolvedValueOnce(reply(envelope(line)))
      .mockResolvedValueOnce(reply(envelope(ledger)))
      .mockResolvedValueOnce(reply(envelope({ rows: [], nextPageToken: null })));
    const api = httpInventoryReadApi(fetchImpl);
    expect(await api.stockStateLabels()).toEqual(labels);
    expect(await api.stockSummary({})).toEqual(summary);
    expect(await api.stock({ pageSize: 2 })).toEqual(page);
    expect(await api.stockLine(line.stockKeyId)).toEqual(line);
    expect(await api.ledger({ stockKeyId: line.stockKeyId, pageSize: 2 })).toEqual(ledger);
    expect(await listLocations(fetchImpl, { type: 'storage' })).toEqual({
      rows: [],
      nextPageToken: null,
    });
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      inventoryReadPaths.stockStateLabels,
      `${inventoryReadPaths.stockSummary}?`,
      `${inventoryReadPaths.stock}?pageSize=2`,
      inventoryReadPaths.stockLine.replace('{stockKeyId}', line.stockKeyId),
      `${inventoryReadPaths.ledger}?stockKeyId=${line.stockKeyId}&pageSize=2`,
      `${inventoryReadPaths.locations}?type=storage`,
    ]);
  });

  it('#1766 reads the hold reasons of the edition', async () => {
    const reasons = [{ code: 'label_query', messageKey: 'sample.label', label: 'Check the label' }];
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope({ reasons })));

    expect(await httpInventoryReadApi(fetchImpl).holdReasons()).toEqual({ reasons });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(holdReasonPaths.holdReasons);
  });

  it('PICK-03 TC8 sends the type, search, page size and page token and parses the next token', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const location = {
      id: '018f0000-0000-7000-8000-000000000001',
      code: 'STO-A1',
      name: 'Shelf a',
      type: 'storage',
      path: 'STO-A1',
    };
    fetchImpl.mockResolvedValueOnce(reply(envelope({ rows: [location], nextPageToken: 'next' })));

    const result = await listLocations(fetchImpl, {
      type: 'storage,staging',
      search: 'sto',
      pageSize: 2,
      pageToken: 'abc',
    });

    expect(result).toEqual({ rows: [location], nextPageToken: 'next' });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${inventoryReadPaths.locations}?type=storage%2Cstaging&search=sto&pageSize=2&pageToken=abc`,
    );
  });

  it('#78 TC4 sends the location type with the stock query', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(page)));
    await httpInventoryReadApi(fetchImpl).stock({ locationType: 'quality', pageSize: 2 });
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      `${inventoryReadPaths.stock}?locationType=quality&pageSize=2`,
    ]);
  });

  it('INV-T17 TC6 returns null for an unknown stock line and rejects bad replies', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 404));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(reply(envelope({ rows: 'no' })));
    const api = httpInventoryReadApi(fetchImpl);
    expect(await api.stockLine('missing')).toBeNull();
    await expect(api.stock({ pageSize: 1 })).rejects.toThrow();
    await expect(api.stock({ pageSize: 1 })).rejects.toThrow();
  });

  it('INV-MV04 TC1 the client reads one movement', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(movementView)));
    const movementId = 'a/b c';
    const read = await httpInventoryReadApi(fetchImpl).movement(movementId, { pageSize: 50 });
    expect(read).toEqual(movementView);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      `${movementReadPaths.movement.replace('{movementId}', 'a%2Fb%20c')}?pageSize=50`,
    ]);
  });

  it('INV-MV04 TC2 a missing movement is null and a failed read throws', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 404));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpInventoryReadApi(fetchImpl);
    expect(await api.movement(sampleId, { pageSize: 50 })).toBeNull();
    await expect(api.movement(sampleId, { pageSize: 50 })).rejects.toThrow(
      'The movement could not be loaded.',
    );
  });

  it('INV-MV04 TC3 the list read sends the page size and token and parses the next token', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply(envelope({ rows: [movementSummary], nextPageToken: 'more' })),
    );
    const read = await httpInventoryReadApi(fetchImpl).movements({ pageSize: 2, pageToken: 'abc' });
    expect(read.nextPageToken).toBe('more');
    expect(read.rows).toEqual([movementSummary]);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      `${movementReadPaths.movements}?pageSize=2&pageToken=abc`,
    ]);
  });

  it('#716 TC1 the client sends the bucket, search and page and parses the reply', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(putAwayPage)));
    const read = await httpInventoryReadApi(fetchImpl).putAwayQueue({
      bucket: 'released',
      search: 'pal',
      pageSize: 2,
      pageToken: 'abc',
    });
    expect(read).toEqual(putAwayPage);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      `${inventoryReadPaths.putAwayQueue}?bucket=released&search=pal&pageSize=2&pageToken=abc`,
    ]);
  });

  it('#716 TC2 a failed read and a reply of the wrong shape both throw', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(reply(envelope({ ...putAwayPage, counts: { released: '1' } })));
    fetchImpl.mockResolvedValueOnce(
      reply(
        envelope({
          ...putAwayPage,
          rows: [
            { ...putAwayPage.rows[0], contents: [{ quantity: { value: 12.5, unit: 'NAR' } }] },
          ],
        }),
      ),
    );
    const api = httpInventoryReadApi(fetchImpl);
    const query = { bucket: 'released', pageSize: 2 } as const;
    await expect(api.putAwayQueue(query)).rejects.toThrow(
      'The put-away queue could not be loaded.',
    );
    await expect(api.putAwayQueue(query)).rejects.toBeInstanceOf(ZodError);
    await expect(api.putAwayQueue(query)).rejects.toBeInstanceOf(ZodError);
  });

  it('#716 TC1 a query with only the bucket and page size sends no search or token', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(putAwayPage)));
    await httpInventoryReadApi(fetchImpl).putAwayQueue({ bucket: 'released', pageSize: 2 });
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      `${inventoryReadPaths.putAwayQueue}?bucket=released&pageSize=2`,
    ]);
  });

  it('#1552 the client reads the pick order of an item at a place and parses the reply', async () => {
    const pickOrder: PickOrder = {
      policy: { id: 'policy_b', version: 1 },
      ordered: true,
      rows: [
        {
          kind: 'loose',
          stockKeyId: sampleId,
          handlingUnit: null,
          lot: { id: sampleId, code: 'L1' },
          expiryDate: '2027-01-01',
          onHand: { value: '10', unit: 'KGM' },
          belowMinimumLife: false,
        },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(pickOrder)));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpInventoryReadApi(fetchImpl);

    const read = await api.pickOrder({ itemId: sampleId, placeId: sampleId });

    expect(read).toEqual(pickOrder);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/inventory/stock/pick-order?itemId=${sampleId}&placeId=${sampleId}`,
    );
    await expect(api.pickOrder({ itemId: sampleId })).rejects.toThrow(
      'The pick order could not be loaded.',
    );
  });

  it('#777 TC1 the client reads the rack at the contract path and parses the reply', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const rack: PlaceRack = {
      rack: { id: sampleId, code: 'RACK-A', name: 'Rack A', path: 'RACK-A', parentName: null },
      places: [
        { id: sampleId, code: 'BIN-1', name: 'Bin 1', occupancy: 'in_use', lockedForCount: true },
      ],
    };
    fetchImpl.mockResolvedValueOnce(reply(envelope(rack)));
    expect(await httpInventoryReadApi(fetchImpl).placeRack(sampleId)).toEqual(rack);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      inventoryReadPaths.placeRack.replace('{locationId}', sampleId),
    ]);
  });

  it('#1765 TC2 reads a handling unit, and null for one that is not found', async () => {
    const unit: HandlingUnitView = {
      id: sampleId,
      code: 'PAL-1',
      typeKey: 'pallet',
      parent: null,
      location: null,
      attributes: [],
      children: [],
      contents: [line],
      nestedContents: [],
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ['data']: unit }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    const api = httpInventoryReadApi(fetchImpl);

    expect(await api.handlingUnit(sampleId)).toEqual(unit);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/inventory/handling-units/${sampleId}`);
    expect(await api.handlingUnit(sampleId)).toBeNull();
    await expect(api.handlingUnit(sampleId)).rejects.toThrow(
      'The handling unit could not be loaded.',
    );
  });

  it('#1774 TC1 reads the nearly full places, and TC3 a failed read throws', async () => {
    const places: NearlyFullPlaces = {
      nearlyFullPercent: 85,
      placeCount: 1,
      places: [{ id: sampleId, code: 'A-01', path: 'MAIN/A-01', used: 9, capacityUnits: 10 }],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(places)));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpInventoryReadApi(fetchImpl);

    expect(await api.nearlyFullPlaces()).toEqual(places);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/inventory/nearly-full-places');
    await expect(api.nearlyFullPlaces()).rejects.toThrow(
      'The nearly full places could not be loaded.',
    );
  });

  it('#1767 TC1 looks a scanned code up as sent', async () => {
    const found: ScanResult = {
      scanned: 'HU 1/2',
      gs1Elements: null,
      references: [
        { kind: 'handling_unit', handlingUnitId: sampleId, code: 'HU 1/2', typeKey: 'pallet' },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(envelope(found)));

    expect(await httpInventoryReadApi(fetchImpl).scan('HU 1/2')).toEqual(found);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${inventoryReadPaths.scan}?scanned=HU+1%2F2`);
  });

  it('#1767 TC3 a label that cannot be read gives null, and any other failure throws', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 400));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    const api = httpInventoryReadApi(fetchImpl);

    expect(await api.scan('(01)123')).toBeNull();
    await expect(api.scan('HU 1/2')).rejects.toThrow('The code could not be looked up.');
  });

  it('#777 TC4 a failed rack read and a reply of the wrong shape both throw', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 404));
    fetchImpl.mockResolvedValueOnce(reply(envelope({ rack: null })));
    const api = httpInventoryReadApi(fetchImpl);
    await expect(api.placeRack(sampleId)).rejects.toThrow('The rack could not be loaded.');
    await expect(api.placeRack(sampleId)).rejects.toBeInstanceOf(ZodError);
  });
});
