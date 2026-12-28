import { readRestClosureReasons } from '../application/read-rest-closure-reasons';

describe('rest closure reasons read', () => {
  it('#2098 TC4 lists the reasons in the pack order', () => {
    const reasons = [
      { code: 'delivered_elsewhere', label: 'Delivered another way' },
      { code: 'buyer_cancelled', label: 'The buyer cancelled the rest' },
      { code: 'supplier_will_not_deliver', label: 'The supplier will not deliver the rest' },
    ];

    expect(readRestClosureReasons({ restClosureReasons: () => reasons }).rows).toEqual(reasons);
  });

  it('#2098 TC5 lists no reasons when the host wires none', () => {
    expect(readRestClosureReasons({}).rows).toEqual([]);
  });
});
