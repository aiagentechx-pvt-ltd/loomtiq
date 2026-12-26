import { describe, expect, it } from 'vitest';
import { pickOrderSchema, putAwayBuckets } from '@loomtiq/contracts';
import { inventorySample, movementSampleIds } from './inventory-sample';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';

describe('memory inventory read api movements', () => {
  it('INV-MV04 TC4 a 120-line movement pages 50, 50 and 20, and an unknown id gives null', async () => {
    const api = new MemoryInventoryReadApi();
    const first = await api.movement(movementSampleIds.large, { pageSize: 50 });
    expect(first?.lines).toHaveLength(50);
    expect(first?.nextPageToken).toBe('50');
    const second = await api.movement(movementSampleIds.large, { pageSize: 50, pageToken: '50' });
    expect(second?.lines).toHaveLength(50);
    expect(second?.lines[0]?.lineNumber).toBe(51);
    expect(second?.movementId).toBe(movementSampleIds.large);
    const third = await api.movement(movementSampleIds.large, { pageSize: 50, pageToken: '100' });
    expect(third?.lines).toHaveLength(20);
    expect(third?.nextPageToken).toBeNull();
    expect(await api.movement('0199b2a0-7c31-7abc-8def-000000000000', { pageSize: 50 })).toBeNull();
  });

  it('INV-MV04 TC4 the list is newest first with a reversal and pages like the server', async () => {
    const api = new MemoryInventoryReadApi();
    const first = await api.movements({ pageSize: 2 });
    expect(first.rows.map((row) => row.movementId)).toEqual([
      movementSampleIds.reversal,
      movementSampleIds.large,
    ]);
    expect(first.rows[0]?.reversalOf).toBe(movementSampleIds.large);
    expect(first.rows[0]).not.toHaveProperty('lines');
    expect(first.nextPageToken).toBe('2');
    const second = await api.movements({ pageSize: 2, pageToken: '2' });
    expect(second.rows.map((row) => row.movementId)).toEqual([movementSampleIds.receipt]);
    expect(second.nextPageToken).toBeNull();
  });
});

describe('memory inventory read api put-away queue', () => {
  it('#716 TC3 a bucket gives its rows and every bucket count', async () => {
    const api = new MemoryInventoryReadApi();
    const released = await api.putAwayQueue({ bucket: 'released', pageSize: 50 });
    expect(released.rows).toHaveLength(6);
    expect(released.rows.every((row) => row.bucket === 'released')).toBe(true);
    expect(released.counts).toEqual({ released: 6, to_inspection: 2, qc_hold: 2 });
    const held = await api.putAwayQueue({ bucket: 'qc_hold', pageSize: 50 });
    expect(held.rows).toHaveLength(2);
    expect(held.counts).toEqual(released.counts);
  });

  it('#716 TC3 pages by offset and the search narrows the rows but not the counts', async () => {
    const api = new MemoryInventoryReadApi();
    const first = await api.putAwayQueue({ bucket: 'released', pageSize: 4 });
    expect(first.rows).toHaveLength(4);
    expect(first.nextPageToken).toBe('4');
    const second = await api.putAwayQueue({ bucket: 'released', pageSize: 4, pageToken: '4' });
    expect(second.rows).toHaveLength(2);
    expect(second.nextPageToken).toBeNull();
    const whole = await api.putAwayQueue({ bucket: 'released', pageSize: 50 });
    expect([...first.rows, ...second.rows].map((row) => row.rowKey)).toEqual(
      whole.rows.map((row) => row.rowKey),
    );
    const searched = await api.putAwayQueue({ bucket: 'released', search: 'pal-0', pageSize: 50 });
    expect(searched.rows.map((row) => row.rowKey)).toEqual([first.rows[0]?.rowKey]);
    expect(searched.counts.released).toBe(6);
    const byPlace = await api.putAwayQueue({ bucket: 'released', search: ' rcv-1', pageSize: 50 });
    expect(byPlace.rows.length).toBeGreaterThan(0);
    expect(byPlace.rows.every((row) => row.location.code === 'RCV-1')).toBe(true);
  });

  it('#716 TC3 a sample with an empty queue gives empty pages', async () => {
    const api = new MemoryInventoryReadApi({ ...inventorySample, putAwayQueue: [] });
    const empty = await api.putAwayQueue({ bucket: 'released', pageSize: 50 });
    expect(empty).toEqual({
      rows: [],
      nextPageToken: null,
      counts: { released: 0, to_inspection: 0, qc_hold: 0 },
    });
  });

  it('#716 TC3 a query that breaks the contract throws', () => {
    const api = new MemoryInventoryReadApi();
    expect(() => api.putAwayQueue({ bucket: 'released', pageSize: 501 })).toThrow();
  });

  it('#716 TC4 the sample has unit and loose rows in every bucket', () => {
    const queue = inventorySample.putAwayQueue;
    for (const bucket of putAwayBuckets) {
      const kinds = queue.filter((row) => row.bucket === bucket).map((row) => row.kind);
      expect(kinds).toContain('handling_unit');
      expect(kinds).toContain('stock_line');
    }
    for (const row of queue) {
      const place = row.location.code;
      expect(row.bucket === 'to_inspection' ? place === 'RCV-1' : true).toBe(true);
      expect(row.bucket === 'qc_hold' ? place === 'QC-1' : true).toBe(true);
      expect(row.contentsMore > 0 ? row.contents.length === 3 : true).toBe(true);
    }
    expect(queue.some((row) => row.contentsMore > 0)).toBe(true);
    expect(queue.some((row) => row.contents.some((content) => content.lot === null))).toBe(true);
    expect(new Set(queue.map((row) => row.rowKey)).size).toBe(queue.length);
  });
});

describe('memory inventory read api pick order', () => {
  it('#1552 lists the available sample stock of the item, at one place when asked', async () => {
    const api = new MemoryInventoryReadApi();
    const available = inventorySample.lines.filter((line) => line.status === 'available');
    const [first] = available;
    if (first === undefined) {
      throw new Error('The sample has no available line.');
    }
    const ofItem = available.filter((line) => line.item.id === first.item.id);

    const everywhere = await api.pickOrder({ itemId: first.item.id });
    const atPlace = await api.pickOrder({ itemId: first.item.id, placeId: first.location.id });

    expect(pickOrderSchema.parse(everywhere).rows).toHaveLength(ofItem.length);
    expect(atPlace.rows.length).toBeGreaterThan(0);
    expect(atPlace.rows).toHaveLength(
      ofItem.filter((line) => line.location.id === first.location.id).length,
    );
  });
});

describe('memory inventory read api place rack', () => {
  it('#777 TC1 a place on the sample rack gives the rack and every place on it', async () => {
    const api = new MemoryInventoryReadApi();
    const [sampleRack] = inventorySample.placeRacks ?? [];
    const place = sampleRack?.places[0];
    expect(place).toBeDefined();
    const read = await api.placeRack(place?.id ?? '');
    expect(read).toEqual(sampleRack);
    expect(read.places.map((each) => each.occupancy)).toContain('in_use');
  });

  it('#777 TC3 the sample has a place locked for a count', () => {
    const places = (inventorySample.placeRacks ?? []).flatMap((rack) => rack.places);
    expect(places.filter((place) => place.lockedForCount)).toHaveLength(1);
  });

  it('#777 TC5 a place on no sample rack gives no rack and no places', async () => {
    const api = new MemoryInventoryReadApi();
    expect(await api.placeRack('0199b2a0-7c31-7abc-8def-000000000000')).toEqual({
      rack: null,
      places: [],
    });
  });
});

describe('memory inventory read api stock search', () => {
  it('#1885 TC1 TC2 finds stock by its handling unit and by its lot', async () => {
    const api = new MemoryInventoryReadApi();
    const byUnit = await api.stock({ search: 'hu-4', pageSize: 200 });
    expect(byUnit.rows.length).toBeGreaterThan(0);
    expect(byUnit.rows.every((row) => row.handlingUnit?.code.startsWith('HU-4'))).toBe(true);
    const byLot = await api.stock({ search: 'LOT-4', pageSize: 200 });
    expect(byLot.rows.length).toBeGreaterThan(0);
    expect(byLot.rows.every((row) => row.lot?.code.startsWith('LOT-4'))).toBe(true);
  });
});

describe('memory inventory read api scan', () => {
  it('#1767 TC1 finds a lot by its code once and nothing for an unknown code', async () => {
    const api = new MemoryInventoryReadApi();
    const lot = inventorySample.lines.find((line) => line.lot !== null)?.lot;
    const found = await api.scan(lot?.code ?? '');
    expect(found?.references).toHaveLength(1);
    expect(found?.references[0]).toMatchObject({ kind: 'lot', lotId: lot?.id });
    expect((await api.scan('NOPE'))?.references).toEqual([]);
  });
});
