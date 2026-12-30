import { readPassRegister } from '../application/read-pass-register';
import type { GateReadCaller } from '../application/read-gate-visit';
import { encodeStopCursor } from '../domain/page-cursor';

const tokenOfStops = encodeStopCursor({
  stoppedAt: '2026-12-29T12:00:00.000Z',
  gateStopId: '0199b2a0-7c31-7abc-8def-0000000000c1',
});
const branchId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const caller: GateReadCaller = {
  // A query that is refused never reaches the database.
  db: {} as never,
  auth: {
    tenantId: '0199b2a0-7c31-7abc-8def-0000000000a1',
    userId: '0199b2a0-7c31-7abc-8def-0000000000a2',
    assignment: { level: 'corporate' },
  },
  resolver: { resolve: () => Promise.reject(new Error('the read was not refused')) },
  ports: { lookupExpectedReceipts: () => Promise.resolve(new Map()) },
};

describe('the pass register, before the database', () => {
  it.each([
    {
      name: 'a token of another list',
      field: 'pageToken',
      query: { pageToken: tokenOfStops },
    },
    { name: 'an unknown direction', field: 'direction', query: { direction: 'sideways' } },
    { name: 'an unknown state', field: 'state', query: { state: 'lost' } },
  ])('#1810 refuses $name, naming the field', async ({ field, query }) => {
    await expect(readPassRegister(caller, branchId, query)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field })],
    });
  });
});
