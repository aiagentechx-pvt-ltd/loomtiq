import type { DispositionPostedEvent, LotResultRecordedEvent } from '@loomtiq/contracts';
import { changeOfDecision, changeOfResult } from '../domain/supplier-period';

const FIRST = '01900000-0000-7000-8000-000000000001';
const SECOND = '01900000-0000-7000-8000-000000000002';

const lot = {
  eventId: '01900000-0000-7000-8000-0000000000e1',
  occurredAt: '2026-11-30T20:00:00.000Z',
  branchId: '01900000-0000-7000-8000-0000000000b1',
  requestId: FIRST,
  firstRequestId: FIRST,
  isReinspection: false,
  requestKind: 'incoming' as const,
  supplierId: '01900000-0000-7000-8000-0000000000a1',
  itemId: '01900000-0000-7000-8000-0000000000c1',
  itemClass: 'fabric',
  businessDate: '2026-12-01',
};
const result: LotResultRecordedEvent = {
  ...lot,
  verdict: 'pass',
  headline: { code: 'score', value: '12.5' },
};
const decision: DispositionPostedEvent = {
  ...lot,
  businessDate: '2027-01-04',
  dispositionId: '01900000-0000-7000-8000-0000000000d1',
  hasLotResult: true,
  action: 'release',
  parts: [{ action: 'release', quantity: { value: '120.5', unit: 'MTR' } }],
};
const december = {
  branchId: lot.branchId,
  supplierId: lot.supplierId,
  itemClass: 'fabric',
  month: '2026-12-01',
  headlineMeasureCode: 'score',
};

describe('what an event adds to the supplier figures', () => {
  it('#1797 TC1 a result counts in the month of its business date, not of its instant', () => {
    expect(changeOfResult(result)).toMatchObject({
      key: december,
      added: { lotsInspected: 1, lotsDecided: 0, lotsScored: 1, scoreTotal: '12.5' },
    });
  });

  it('#1797 TC1 a result without a headline figure is inspected but not scored', () => {
    expect(changeOfResult({ ...result, headline: null })).toMatchObject({
      key: { ...december, headlineMeasureCode: null },
      added: { lotsInspected: 1, lotsScored: 0, scoreTotal: '0' },
    });
  });

  it.each([
    ['release', { lotsDecided: 1, lotsPassedFirstTime: 1, lotsRejected: 0 }],
    ['partial_release', { lotsDecided: 1, lotsPassedFirstTime: 0, lotsRejected: 0 }],
    ['inspect_more', { lotsDecided: 1, lotsPassedFirstTime: 0, lotsRejected: 0 }],
    ['reject', { lotsDecided: 1, lotsPassedFirstTime: 0, lotsRejected: 1 }],
  ] as const)(
    '#1797 TC1 a first decision to %s counts in the row of its result',
    (action, added) => {
      expect(changeOfDecision({ ...decision, action }, result)).toMatchObject({
        key: december,
        added: { lotsInspected: 0, ...added },
      });
    },
  );

  it('#1797 TC1 a further round counts no second lot, and only its rejection counts', () => {
    const round = { requestId: SECOND };
    expect(changeOfResult({ ...result, ...round })).toBeNull();
    expect(changeOfDecision({ ...decision, ...round }, result)).toBeNull();
    expect(changeOfDecision({ ...decision, ...round, action: 'reject' }, result)).toMatchObject({
      key: december,
      added: { lotsDecided: 0, lotsRejected: 1 },
    });
  });

  it('#1797 TC1 a lot inspected again after its decision is no second lot', () => {
    const again = { requestId: SECOND, firstRequestId: SECOND, isReinspection: true };
    expect(changeOfResult({ ...result, ...again })).toBeNull();
    for (const action of ['release', 'reject'] as const) {
      const event = { ...decision, ...again, action };
      expect(changeOfDecision(event, { ...result, ...again })).toBeNull();
      expect(changeOfDecision({ ...event, hasLotResult: false }, undefined)).toBeNull();
    }
  });

  it('#1797 TC1 a lot judged before events were kept counts nowhere, however it is decided', () => {
    expect(changeOfDecision(decision, undefined)).toBeNull();
    expect(changeOfDecision({ ...decision, action: 'reject' }, undefined)).toBeNull();
  });

  it('#1797 TC1 a lot that was never judged counts only when it is rejected, in the month of the decision', () => {
    const unjudged = { ...decision, hasLotResult: false };
    expect(changeOfDecision(unjudged, undefined)).toBeNull();
    expect(changeOfDecision({ ...unjudged, action: 'reject' }, undefined)).toMatchObject({
      key: { ...december, month: '2027-01-01', headlineMeasureCode: null },
      added: { lotsInspected: 1, lotsDecided: 1, lotsRejected: 1 },
    });
  });

  it('#1797 TC3 leaves out what no supplier sent, and what is no incoming lot', () => {
    expect(changeOfResult({ ...result, supplierId: null })).toBeNull();
    expect(changeOfResult({ ...result, requestKind: 'retest' })).toBeNull();
    const withoutSupplier = {
      ...decision,
      hasLotResult: false,
      action: 'reject' as const,
      supplierId: null,
    };
    expect(changeOfDecision(withoutSupplier, undefined)).toBeNull();
  });
});
