import { gateStopSchema, gateStopsQuerySchema, gateStopLimits } from '../src/gate-stop';
import {
  gateStopErrors,
  holdVehicleSchema,
  turnHeldVehicleAwaySchema,
} from '../src/gate-stop-commands';

const idAt = (index: number) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
const idsOf = (count: number) => Array.from({ length: count }, (_, index) => idAt(index + 100));

const hold = {
  commandId: idAt(1),
  businessDate: '2026-12-26',
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  expectedReceiptIds: [],
  reasonCode: 'papers_missing',
};

const person = { id: idAt(2), name: 'Guard' };
const heldStop = {
  id: idAt(3),
  status: 'held',
  vehicleRef: 'KA01AB1234',
  driverName: 'Ravi',
  expectedReceipts: [{ id: idAt(4), number: null }],
  reasonCode: 'papers_missing',
  note: null,
  photoFileIds: [],
  stoppedBy: person,
  stoppedAt: '2026-12-26T04:00:00.000Z',
  decision: null,
  heldSeconds: 2400,
  asOf: '2026-12-26T04:40:00.000Z',
};
const turnedAway = {
  decidedBy: person,
  decidedAt: '2026-12-26T04:40:00.000Z',
  reasonCode: 'seal_broken',
  note: null,
};

function failedPaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}
const failedHoldPaths = (fields: object) =>
  failedPaths(holdVehicleSchema.safeParse({ ...hold, ...fields }));

describe('gate stop contract', () => {
  it('#1993 TC1 takes no expected receipt or up to ten, and refuses eleven', () => {
    expect(failedHoldPaths({ expectedReceiptIds: [] })).toEqual([]);
    expect(failedHoldPaths({ expectedReceiptIds: idsOf(10) })).toEqual([]);
    expect(failedHoldPaths({ expectedReceiptIds: idsOf(11) })).toEqual(['expectedReceiptIds']);
  });

  it('#1993 TC2 refuses a repeated receipt, a long note and eleven photos, each on its field', () => {
    expect(failedHoldPaths({ expectedReceiptIds: [idAt(4), idAt(4)] })).toEqual([
      'expectedReceiptIds',
    ]);
    expect(failedHoldPaths({ note: 'n'.repeat(gateStopLimits.noteLength) })).toEqual([]);
    expect(failedHoldPaths({ note: 'n'.repeat(gateStopLimits.noteLength + 1) })).toEqual(['note']);
    expect(failedHoldPaths({ photoFileIds: idsOf(11) })).toEqual(['photoFileIds']);
    expect(failedHoldPaths({ photoFileIds: [idAt(5), idAt(5)] })).toEqual(['photoFileIds']);
  });

  it('#1993 TC3 takes a reason code of lower-case letters, digits and underscores', () => {
    expect(failedHoldPaths({ reasonCode: 'papers_missing' })).toEqual([]);
    for (const reasonCode of ['Papers', 'papers missing', '', 'r'.repeat(41)]) {
      expect(failedHoldPaths({ reasonCode }), reasonCode).toEqual(['reasonCode']);
    }
  });

  it('#1993 TC6 reads a held stop, and refuses a decided one without its decision', () => {
    expect(gateStopSchema.safeParse(heldStop).success).toBe(true);
    const decided = { ...heldStop, status: 'turned_away', decision: turnedAway };
    expect(gateStopSchema.safeParse(decided).success).toBe(true);
    expect(failedPaths(gateStopSchema.safeParse({ ...decided, decision: null }))).toEqual([
      'decision',
    ]);
    expect(failedPaths(gateStopSchema.safeParse({ ...heldStop, decision: turnedAway }))).toEqual([
      'decision',
    ]);
    expect(failedPaths(gateStopSchema.safeParse({ ...heldStop, heldSeconds: -1 }))).toEqual([
      'heldSeconds',
    ]);
  });

  it('#1993 TC7 lists the held stops unless another status is asked', () => {
    expect(gateStopsQuerySchema.parse({}).status).toBe('held');
    expect(gateStopsQuerySchema.parse({ status: 'let_in' }).status).toBe('let_in');
    expect(gateStopsQuerySchema.safeParse({ status: 'parked' }).success).toBe(false);
  });

  it('#1993 needs the stop and a reason to turn a held vehicle away', () => {
    const { commandId, businessDate, reasonCode } = hold;
    const turnAway = { commandId, businessDate, reasonCode, gateStopId: idAt(3) };
    expect(turnHeldVehicleAwaySchema.safeParse(turnAway).success).toBe(true);
    const failed = turnHeldVehicleAwaySchema.safeParse({ commandId, businessDate });
    expect(failedPaths(failed)).toEqual(['gateStopId', 'reasonCode']);
  });

  it('#1993 exports the six error codes', () => {
    expect(Object.values(gateStopErrors).map((error) => error.code)).toEqual([
      'expected_receipt_held',
      'gate_stop_not_found',
      'gate_stop_not_held',
      'stop_reason_unknown',
      'stop_note_required',
      'gate_stop_edit_required',
    ]);
  });

  it('#1993 refuses a note about letting a vehicle in without the stop, naming the note', () => {
    const gateIn = {
      commandId: '0199b2a0-7c31-7abc-8def-000000000001',
      businessDate: '2026-12-07',
      vehicleRef: 'TRK-4471',
      driverName: 'Ravi',
      expectedReceiptIds: ['0199b2a0-7c31-7abc-8def-000000000010'],
      letInNote: 'The papers came by courier',
    };

    expect(recordGateInSchema.safeParse(gateIn).error?.issues[0]?.path).toEqual(['letInNote']);
    const gateStopId = '0199b2a0-7c31-7abc-8def-0000000000e1';
    expect(recordGateInSchema.safeParse({ ...gateIn, gateStopId }).success).toBe(true);
  });
});
