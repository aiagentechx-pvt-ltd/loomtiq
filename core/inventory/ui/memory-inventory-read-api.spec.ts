import { describe, expect, it } from 'vitest';
import { movementSampleIds } from './inventory-sample';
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
