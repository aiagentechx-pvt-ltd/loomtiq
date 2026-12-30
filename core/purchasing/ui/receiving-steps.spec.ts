import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { ReceivingLineState } from './receiving-line';
import { receivingStepOrder, receivingStepStates } from './receiving-steps';

const quantity = { value: '100.000', unit: 'PCS' };

const line: ReceivingLineState = {
  purchaseOrderLineId: 'pol-1',
  onExpectedReceipt: true,
  purchaseOrderNumber: 'PO-1',
  lineNumber: 10,
  variantLabel: null,
  lotPosition: null,
  lineId: null,
  item: { code: 'FAB-1', name: 'Cotton' },
  expectedQuantity: quantity,
  openQuantity: quantity,
  closedBefore: null,
  countedValue: '100.000',
  lotCode: '',
  trackedByLot: false,
  manufactureDate: null,
  expiryDate: null,
  toLocationId: 'loc-1',
  declaredUnits: [],
  openClaims: [],
  replacesClaims: [],
  discrepancies: [],
  toleranceResult: 'within',
  needsApproval: false,
};

const outsideTolerance: ReceivingLineState = {
  ...line,
  countedValue: '120.000',
  toleranceResult: 'over',
  needsApproval: true,
};

const recordedDiscrepancy = {
  kind: 'excess',
  quantity: { value: '20.000', unit: 'PCS' },
  reasonCode: 'SUPPLIER_EXTRA',
  disposition: 'accept',
  note: null,
  photoFileIds: [],
} as const satisfies DiscrepancyDraft;

/** The steps the page only shows: the gate visit exists in these tests, the other two never move. */
const outsideFlow = { gate: 'done', dimensions: 'waiting', putaway: 'waiting' } as const;

describe('receivingStepStates', () => {
  it('RCV-U1 TC1 lists the six steps in the order of the page', () => {
    expect(receivingStepOrder).toEqual([
      'gate',
      'dimensions',
      'receive',
      'resolve',
      'confirm',
      'putaway',
    ]);
  });

  it('#89 TC1 RCV-U1 TC6 starts at receive on a fresh page', () => {
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [line],
        unloadingState: 'not_started',
      }),
    ).toEqual({ ...outsideFlow, receive: 'current', resolve: 'waiting', confirm: 'waiting' });
  });

  it('#89 TC2 RCV-U1 TC6 asks to resolve a line beyond tolerance with no discrepancy', () => {
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [outsideTolerance],
        unloadingState: 'running',
      }),
    ).toEqual({ ...outsideFlow, receive: 'done', resolve: 'current', confirm: 'waiting' });
  });

  it('#2304 moves on once one lot of the order line carries a discrepancy', () => {
    const lots = [
      { ...outsideTolerance, lotPosition: 1 },
      { ...outsideTolerance, lotPosition: 2, discrepancies: [recordedDiscrepancy] },
    ];
    const steps = receivingStepStates({
      hasGateVisit: true,
      confirmedNumber: null,
      lines: lots,
      unloadingState: 'running',
    });

    expect(steps).toEqual({
      ...outsideFlow,
      receive: 'current',
      resolve: 'waiting',
      confirm: 'waiting',
    });
  });

  it('#89 TC2 RCV-U1 TC6 moves on once the line carries a discrepancy', () => {
    const resolved = { ...outsideTolerance, discrepancies: [recordedDiscrepancy] };
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [resolved],
        unloadingState: 'running',
      }),
    ).toEqual({ ...outsideFlow, receive: 'current', resolve: 'waiting', confirm: 'waiting' });
  });

  it('#89 TC3 RCV-U1 TC6 marks every step done once confirmed', () => {
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: 'GRN-1',
        lines: [outsideTolerance],
        unloadingState: 'not_started',
      }),
    ).toEqual({ ...outsideFlow, receive: 'done', resolve: 'done', confirm: 'done' });
  });

  it('#89 TC3 RCV-U1 TC6 offers confirm when unloading is completed and nothing waits', () => {
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [line],
        unloadingState: 'completed',
      }),
    ).toEqual({ ...outsideFlow, receive: 'done', resolve: 'done', confirm: 'current' });
  });

  it('RCV-U1 TC3 shows Gate in as waiting when the delivery has no gate visit', () => {
    const states = receivingStepStates({
      hasGateVisit: false,
      confirmedNumber: null,
      lines: [line],
      unloadingState: 'not_started',
    });
    expect(states.gate).toBe('waiting');
    expect(states.receive).toBe('current');
  });

  it('RCV-U1 TC5 keeps Dimensions and Putaway waiting even after confirm', () => {
    const states = receivingStepStates({
      hasGateVisit: true,
      confirmedNumber: 'GRN-1',
      lines: [line],
      unloadingState: 'completed',
    });
    expect(states.dimensions).toBe('waiting');
    expect(states.putaway).toBe('waiting');
  });

  it('#868 TC1 marks Confirm current with Gate in and Unload done on review once unloading closed', () => {
    expect(
      receivingStepStates({
        page: 'review',
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [line],
        unloadingState: 'completed',
      }),
    ).toEqual({ ...outsideFlow, receive: 'done', resolve: 'done', confirm: 'current' });
  });

  it('#868 TC2 keeps Unload not done and Confirm current on review while unloading is open', () => {
    expect(
      receivingStepStates({
        page: 'review',
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [line],
        unloadingState: 'running',
      }),
    ).toEqual({ ...outsideFlow, receive: 'waiting', resolve: 'waiting', confirm: 'current' });
  });

  it('#868 TC3 leaves the work page unchanged', () => {
    const args = {
      hasGateVisit: true,
      confirmedNumber: null,
      lines: [line],
      unloadingState: 'running',
    } as const;
    expect(receivingStepStates({ ...args, page: 'work' })).toEqual(receivingStepStates(args));
    expect(receivingStepStates({ ...args, page: 'work' }).receive).toBe('current');
  });
});
