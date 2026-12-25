import { translate as t } from '@loomtiq/i18n';
import {
  decisionsReadAt as readAt,
  differingCount,
  disputedReceipt,
  failedDocument,
  hoursAgo,
  waitingLot,
} from './decision-samples';
import { decisionTexts, oldestFirst, type OpenDecision } from './open-decisions';

const allRights = { canDecideLots: true, canOpenReceipts: true };

function textOf(decision: OpenDecision, rights = allRights) {
  return decisionTexts(t, { oldest: [decision], readAt }, rights)[0];
}

describe('open decisions', () => {
  it('#1285 TC1 gives no wait below zero when the clock of the computer is behind', () => {
    const row = { ...waitingLot, decisionWaitingSince: hoursAgo(-0.2) };

    expect(textOf({ kind: 'lot', row })?.wait).toEqual({ amount: 0, unit: 'hours' });
  });

  it('#1284 TC1 puts the longest wait first and one without an instant last', () => {
    const undated: OpenDecision = {
      kind: 'lot',
      row: { ...waitingLot, decisionWaitingSince: null },
    };
    const sorted = oldestFirst([
      undated,
      { kind: 'count', row: differingCount },
      { kind: 'receipt', row: disputedReceipt },
      { kind: 'posting', row: failedDocument },
      { kind: 'lot', row: waitingLot },
    ]);

    expect(decisionTexts(t, { oldest: sorted, readAt }, allRights).map(({ age }) => age)).toEqual([
      '31 h',
      '26 h',
      '19 h',
      '8 h',
      null,
    ]);
  });

  it('#1643 TC6 names every lot of a request that covers several', () => {
    const lots = [
      { code: 'LOT-A', quantity: { value: '5', unit: 'KG' }, handlingUnitCodes: ['UNIT-1'] },
      {
        code: 'LOT-B',
        quantity: { value: '7.5', unit: 'KG' },
        handlingUnitCodes: ['UNIT-2', 'UNIT-3'],
      },
    ];
    const row = { ...waitingLot, lots };

    expect(textOf({ kind: 'lot', row })?.name).toBe(`Lots LOT-A, LOT-B · ${row.item.name}`);
  });

  it.each([
    { hours: 0.5, age: 'Under 1 h' },
    { hours: -0.2, age: 'Under 1 h' },
    { hours: 1, age: '1 h' },
    { hours: 48.9, age: '48 h' },
    { hours: 49, age: '2 d' },
    { hours: 75, age: '3 d' },
  ])('#1284 TC1 shows a wait of $hours hours as $age', ({ hours, age }) => {
    const row = { ...waitingLot, decisionWaitingSince: hoursAgo(hours) };

    expect(textOf({ kind: 'lot', row })?.age).toBe(age);
  });

  it.each([
    { change: { status: 'error' as const, attemptCount: 3 }, why: 'Failed 3×', tone: 'error' },
    { change: { status: 'error' as const, attemptCount: 0 }, why: 'Failed', tone: 'error' },
    { change: { status: 'held' as const, attemptCount: 1 }, why: 'On hold', tone: 'warning' },
  ])('#1284 TC1 says $why for a document', ({ change, why, tone }) => {
    expect(textOf({ kind: 'posting', row: { ...failedDocument, ...change } })).toMatchObject({
      why,
      tone,
    });
  });

  it('#1284 TC1 tells the age of a document that was never tried from its place in the queue', () => {
    const row = { ...failedDocument, attemptCount: 0, lastAttemptAt: null };

    expect(textOf({ kind: 'posting', row })?.age).toBe('2 d');
  });

  it('#1284 TC1 names a document without a number by its flow, date and reference', () => {
    const row = { ...failedDocument, documentCode: null };

    expect(textOf({ kind: 'posting', row })?.name).toContain('22 Dec 2026');
  });

  it('#1284 TC5 gives each decision its own page', () => {
    const decisions: OpenDecision[] = [
      { kind: 'lot', row: waitingLot },
      { kind: 'receipt', row: disputedReceipt },
      { kind: 'count', row: differingCount },
      { kind: 'posting', row: failedDocument },
    ];

    expect(decisions.map((decision) => textOf(decision)?.address)).toEqual([
      `/quality/requests/${waitingLot.requestId}`,
      '/purchasing/receiving/0199b2a0-7c31-7abc-8def-710000000001?goodsReceipt=0199b2a0-7c31-7abc-8def-710000000002',
      '/inventory/count/0199b2a0-7c31-7abc-8def-720000000001',
      '/connectors/runs?connection=0199b2a0-7c31-7abc-8def-730000000002',
    ]);
  });

  it('#1284 TC5 gives no page without the right to open it, or without an expected receipt', () => {
    const noRights = { canDecideLots: false, canOpenReceipts: false };
    const unexpected = { ...disputedReceipt, expectedReceiptId: null };

    expect(textOf({ kind: 'lot', row: waitingLot }, noRights)?.address).toBeNull();
    expect(textOf({ kind: 'receipt', row: disputedReceipt }, noRights)?.address).toBeNull();
    expect(textOf({ kind: 'receipt', row: unexpected })?.address).toBeNull();
  });
});
