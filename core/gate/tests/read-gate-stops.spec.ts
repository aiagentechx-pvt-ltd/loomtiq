import { gateStopErrors } from '@loomtiq/contracts';
import { readGateStop, readGateStops } from '../application/read-gate-stops';
import type { GateReadCaller } from '../application/read-gate-visit';
import { readStopReasons } from '../application/read-stop-reasons';

const tenantId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const userId = '0199b2a0-7c31-7abc-8def-0000000000a2';

const caller: GateReadCaller = {
  // A query that is refused never reaches the database.
  db: {} as never,
  auth: { tenantId, userId, assignment: { level: 'corporate' } },
  resolver: { resolve: () => Promise.reject(new Error('the read was not refused')) },
  ports: { lookupExpectedReceipts: () => Promise.resolve(new Map()) },
};

const stopReasons = () => [
  { code: 'papers_missing', messageKey: 'pack.sample.papers_missing', noteRequired: false },
  { code: 'other', messageKey: 'pack.sample.other', noteRequired: true },
];

describe('the reads of the stops, before the database', () => {
  it.each([
    { field: 'pageToken', query: { pageToken: 'not-a-token' } },
    { field: 'status', query: { status: 'lost' } },
  ])('#2004 TC7 refuses a bad $field, naming it', async ({ field, query }) => {
    await expect(readGateStops(caller, query)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field })],
    });
  });

  it('#2004 TC4 finds no stop under an address that is not an id', async () => {
    await expect(readGateStop(caller, 'turn-away')).rejects.toMatchObject({
      refusal: gateStopErrors.gateStopNotFound,
    });
  });

  it('#2004 TC8 gives each reason of the pack its words and its flag', () => {
    const stopReasonLabels = new Map([
      ['papers_missing', 'Papers missing'],
      ['other', 'Other'],
    ]);

    expect(readStopReasons({ stopReasons, stopReasonLabels })).toEqual([
      { code: 'papers_missing', label: 'Papers missing', noteRequired: false },
      { code: 'other', label: 'Other', noteRequired: true },
    ]);
  });

  it('#2004 TC8 shows the code of a reason without words, and no reason when the host has none', () => {
    expect(readStopReasons({ stopReasons }).map((reason) => reason.label)).toEqual([
      'papers_missing',
      'other',
    ]);
    expect(readStopReasons({})).toEqual([]);
  });
});
