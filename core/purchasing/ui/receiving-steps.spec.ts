import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { ReceivingLineState } from './receiving-line';
import { receivingStepStates } from './receiving-steps';

const quantity = { value: '100.000', unit: 'PCS' };

const line: ReceivingLineState = {
  purchaseOrderLineId: 'pol-1',
  lineId: null,
  item: { code: 'FAB-1', name: 'Cotton' },
  expectedQuantity: quantity,
  openQuantity: quantity,
  countedValue: '100.000',
  lotCode: '',
  toLocationId: 'loc-1',
  declaredUnits: [],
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

describe('receivingStepStates', () => {
  it('#89 TC1 starts at receive on a fresh page', () => {
    expect(
      receivingStepStates({ confirmedNumber: null, lines: [line], unloadingState: 'not_started' }),
    ).toEqual({ receive: 'current', resolve: 'waiting', confirm: 'waiting' });
  });

  it('#89 TC2 asks to resolve a line beyond tolerance with no discrepancy', () => {
    expect(
      receivingStepStates({
        confirmedNumber: null,
        lines: [outsideTolerance],
        unloadingState: 'running',
      }),
    ).toEqual({ receive: 'done', resolve: 'current', confirm: 'waiting' });
  });

  it('#89 TC2 moves on once the line carries a discrepancy', () => {
    const resolved = { ...outsideTolerance, discrepancies: [recordedDiscrepancy] };
    expect(
      receivingStepStates({ confirmedNumber: null, lines: [resolved], unloadingState: 'running' }),
    ).toEqual({ receive: 'current', resolve: 'waiting', confirm: 'waiting' });
  });

  it('#89 TC3 marks every step done once confirmed', () => {
    expect(
      receivingStepStates({
        confirmedNumber: 'GRN-1',
        lines: [outsideTolerance],
        unloadingState: 'not_started',
      }),
    ).toEqual({ receive: 'done', resolve: 'done', confirm: 'done' });
  });

  it('#89 TC3 offers confirm when unloading is completed and nothing waits', () => {
    expect(
      receivingStepStates({ confirmedNumber: null, lines: [line], unloadingState: 'completed' }),
    ).toEqual({ receive: 'done', resolve: 'done', confirm: 'current' });
  });
});
