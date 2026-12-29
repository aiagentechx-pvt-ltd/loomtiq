import { removedDiscrepancies, type RecordedLine } from '../domain';

const damaged = {
  kind: 'damaged',
  quantityValue: '2',
  reasonCode: 'broken',
  disposition: 'return',
};

function lineWith(
  discrepancies: RecordedLine['discrepancies'],
  purchaseOrderLineId = 'order-line-1',
): RecordedLine {
  return { purchaseOrderLineId, unit: 'PCS', discrepancies };
}

describe('discrepancies a save removes', () => {
  it('#2388 TC3 #2392 TC3 names the one that is gone in parts, with its line', () => {
    const excess = { ...damaged, kind: 'excess' };

    expect(removedDiscrepancies([lineWith([damaged, excess])], [lineWith([excess])])).toEqual([
      {
        purchaseOrderLineId: 'order-line-1',
        kind: 'damaged',
        quantity: { value: '2', unit: 'PCS' },
        reasonCode: 'broken',
        disposition: 'return',
      },
    ]);
  });

  it('#2392 TC3 names the parts from before when only the decision differs', () => {
    const claimed = { ...damaged, disposition: 'claim' };

    expect(removedDiscrepancies([lineWith([damaged])], [lineWith([claimed])])).toMatchObject([
      { kind: 'damaged', disposition: 'return' },
    ]);
  });

  it('#2388 TC3 names one of two equal discrepancies when one is gone', () => {
    expect(
      removedDiscrepancies([lineWith([damaged, damaged])], [lineWith([damaged])]),
    ).toHaveLength(1);
  });

  it('#2388 TC3 names nothing when the quantity is only written with more decimals', () => {
    const stored = { ...damaged, quantityValue: '2.0000' };

    expect(removedDiscrepancies([lineWith([stored])], [lineWith([damaged])])).toEqual([]);
  });

  it('#2388 TC3 names the one of a line when another line keeps an equal one', () => {
    const before = [lineWith([damaged]), lineWith([damaged], 'order-line-2')];
    const after = [lineWith([]), lineWith([damaged], 'order-line-2')];

    expect(removedDiscrepancies(before, after)).toMatchObject([
      { purchaseOrderLineId: 'order-line-1' },
    ]);
  });
});
