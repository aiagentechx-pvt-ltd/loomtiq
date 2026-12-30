import { AuthErrorCode, PermissionCatalogue } from '@loomtiq/auth';
import { gateStopErrors } from '@loomtiq/contracts';
import { GateController } from '../api/gate.controller';
import type { GateRequest } from '../api/request';
import { readGateStop, readGateStops } from '../application/read-gate-stops';
import type { GateReadCaller } from '../application/read-gate-visit';
import { readStopReasons } from '../application/read-stop-reasons';

const tenantId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const userId = '0199b2a0-7c31-7abc-8def-0000000000a2';
const stopId = '0199b2a0-7c31-7abc-8def-0000000000c1';
const branchId = '0199b2a0-7c31-7abc-8def-0000000000b1';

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
    await expect(readGateStops(caller, branchId, query)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field })],
    });
  });

  it.each<{
    read: string;
    readWith: (controller: GateController, request: GateRequest) => unknown;
  }>([
    { read: '#2466 TC3 refuses the list', readWith: (gate, request) => gate.stops(request, {}) },
    {
      read: '#2472 TC3 refuses a stop by its id',
      readWith: (gate, request) => gate.stop(request, stopId),
    },
    {
      read: '#2472 TC3 refuses the vehicles on site',
      readWith: (gate, request) => gate.onSite(request, {}),
    },
  ])('$read to a person with no active branch', async ({ readWith }) => {
    const controller = new GateController({ ...caller, catalogue: new PermissionCatalogue() });
    const accessPrincipal = {
      loginId: 'guard',
      permissions: new Set(['gate.stop.view']),
      auth: caller.auth,
      activeBranchId: null,
    };

    await expect(readWith(controller, { accessPrincipal })).rejects.toMatchObject({
      code: AuthErrorCode.outsideScope,
    });
  });

  it('#2004 TC4 finds no stop under an address that is not an id', async () => {
    await expect(readGateStop(caller, branchId, 'turn-away')).rejects.toMatchObject({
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
