import { describe, expect, it } from 'vitest';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';
import { packageFigures, reviewFigures, type ReviewLine } from './receiving-review-figures';

const ORDER_LINE = '0199b2a0-7c31-7abc-8def-130000000001';

function lineOf(args: {
  unit: string;
  expected: string;
  counted: string;
  underPercent?: string;
  damaged?: string;
  /** The same for the lots of one order line; left out, the line is an order line of its own. */
  orderLineId?: string;
}): ReviewLine {
  const openQuantity = { value: args.expected, unit: args.unit };
  return {
    purchaseOrderLineId: args.orderLineId ?? crypto.randomUUID(),
    expectedQuantity: openQuantity,
    countedQuantity: { value: args.counted, unit: args.unit },
    toleranceCheck: {
      openQuantity,
      overPercent: '5.000000',
      underPercent: args.underPercent ?? '5.000000',
      approvalBeyond: true,
      result: 'within',
    },
    discrepancies:
      args.damaged === undefined
        ? []
        : [
            {
              discrepancyId: '0199b2a0-7c31-7abc-8def-120000000001',
              kind: 'damaged',
              quantity: { value: args.damaged, unit: args.unit },
              reasonCode: 'damage_in_transit',
              disposition: 'claim',
              note: null,
              photoFileIds: [],
            },
          ],
  };
}

describe('review figures', () => {
  it('#2306 TC3 counts a line that the expected receipt does not name', () => {
    const figures = reviewFigures([
      lineOf({ unit: 'PCS', expected: '100', counted: '100' }),
      lineOf({ unit: 'PCS', expected: '40', counted: '30' }),
    ]);

    expect(figures).toMatchObject({
      expected: [{ value: '140', unit: 'PCS' }],
      received: [{ value: '130', unit: 'PCS' }],
      short: [{ value: '10', unit: 'PCS' }],
    });
  });

  it('RCV-U8 TC1 adds expected, received and short per unit and never across units', () => {
    const figures = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '40.000000', counted: '38.000000' }),
      lineOf({ unit: 'ROLL', expected: '46.000000', counted: '44.000000' }),
      lineOf({ unit: 'KGM', expected: '10.500000', counted: '10.500000' }),
    ]);

    expect(figures.expected).toEqual([
      { value: '86', unit: 'ROLL' },
      { value: '10.5', unit: 'KGM' },
    ]);
    expect(figures.received).toEqual([
      { value: '82', unit: 'ROLL' },
      { value: '10.5', unit: 'KGM' },
    ]);
    expect(figures.short).toEqual([{ value: '4', unit: 'ROLL' }]);
  });

  it('#2303 TC4 counts the expected quantity of an order line once for two lots that complete it', () => {
    const lot = lineOf({ unit: 'ROLL', expected: '86', counted: '43', orderLineId: ORDER_LINE });

    expect(reviewFigures([lot, lot])).toMatchObject({
      expected: [{ value: '86', unit: 'ROLL' }],
      received: [{ value: '86', unit: 'ROLL' }],
      short: [],
      shortPercent: null,
    });
  });

  it('#2303 TC5 shows what two lots together leave short', () => {
    const lot = lineOf({ unit: 'ROLL', expected: '86', counted: '40', orderLineId: ORDER_LINE });

    expect(reviewFigures([lot, lot])).toMatchObject({
      expected: [{ value: '86', unit: 'ROLL' }],
      received: [{ value: '80', unit: 'ROLL' }],
      short: [{ value: '6', unit: 'ROLL' }],
      shortPercent: '7.0',
    });
  });

  it('#2303 TC6 does not cover the shortage of one order line with the excess of another', () => {
    const figures = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '40', counted: '38' }),
      lineOf({ unit: 'ROLL', expected: '40', counted: '42' }),
    ]);

    expect(figures.expected).toEqual([{ value: '80', unit: 'ROLL' }]);
    expect(figures.short).toEqual([{ value: '2', unit: 'ROLL' }]);
  });

  it('RCV-U8 TC1 counts an excess line as no shortage', () => {
    const figures = reviewFigures([lineOf({ unit: 'ROLL', expected: '10', counted: '12' })]);

    expect(figures.short).toEqual([]);
    expect(figures.shortPercent).toBeNull();
  });

  it('RCV-U8 TC2 gives 4.7 percent for 4 short of 86', () => {
    const figures = reviewFigures([lineOf({ unit: 'ROLL', expected: '86', counted: '82' })]);

    expect(figures.shortPercent).toBe('4.7');
  });

  it('RCV-U8 TC2 rounds a half up: 1 short of 16 is 6.3 percent', () => {
    const figures = reviewFigures([lineOf({ unit: 'ROLL', expected: '16', counted: '15' })]);

    expect(figures.shortPercent).toBe('6.3');
  });

  it('RCV-U8 TC2 gives no percent when the delivery has more than one unit', () => {
    const figures = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '86', counted: '82' }),
      lineOf({ unit: 'KGM', expected: '10', counted: '10' }),
    ]);

    expect(figures.shortPercent).toBeNull();
    expect(figures.shortTolerancePercent).toBeNull();
  });

  it('RCV-U8 TC3 names the tolerance only when every line shares it', () => {
    const shared = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '40', counted: '36', underPercent: '2.000000' }),
      lineOf({ unit: 'ROLL', expected: '46', counted: '46', underPercent: '2.000000' }),
    ]);
    const differing = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '40', counted: '36', underPercent: '2.000000' }),
      lineOf({ unit: 'ROLL', expected: '46', counted: '46', underPercent: '5.000000' }),
    ]);

    expect(shared.shortTolerancePercent).toBe('2');
    expect(differing.shortTolerancePercent).toBeNull();
    expect(differing.shortPercent).toBe('4.7');
  });

  it('RCV-U8 TC5 adds the damaged quantity and counts the damaged discrepancies', () => {
    const figures = reviewFigures([
      lineOf({ unit: 'ROLL', expected: '10', counted: '10', damaged: '1' }),
      lineOf({ unit: 'ROLL', expected: '10', counted: '10', damaged: '2' }),
      lineOf({ unit: 'ROLL', expected: '10', counted: '10' }),
    ]);

    expect(figures.damaged).toEqual([{ value: '3', unit: 'ROLL' }]);
    expect(figures.damagedCount).toBe(2);
  });
});

describe('review package figures', () => {
  it('RCV-U8 TC4 counts the packages beyond tolerance, the weighed and the declared', () => {
    const { receivedPackages } = createPurchasingReceivingSample();

    const figures = packageFigures(receivedPackages);

    expect(figures.beyondTolerance).toBe(2);
    expect(figures.declared).toBe(receivedPackages.length);
    expect(figures.weighed).toBe(receivedPackages.filter((row) => row.weighing !== null).length);
  });
});
