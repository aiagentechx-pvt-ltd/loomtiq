import {
  acceptedQuantity,
  checkTolerance,
  differenceNeedsDiscrepancy,
  type DiscrepancyLine,
} from '../domain';

function discrepancy(
  kind: DiscrepancyLine['kind'],
  quantity: string,
  disposition: DiscrepancyLine['disposition'] = 'accept',
): DiscrepancyLine {
  return { kind, quantity, disposition };
}

describe('receipt tolerance', () => {
  it('PUR-T02 TC2 accepts a count equal to the open quantity and a count exactly on the limit', () => {
    expect(checkTolerance('100', '100').result).toBe('within');
    expect(checkTolerance('100', '105').result).toBe('within');
    expect(checkTolerance('100', '95').result).toBe('within');
  });

  it('PUR-T02 TC2 flags a count just past the limit and asks for approval', () => {
    expect(checkTolerance('100', '105.000001')).toEqual({
      result: 'over',
      overPercent: '5',
      underPercent: '5',
      needsApproval: true,
    });
    expect(checkTolerance('100', '94.999999')).toMatchObject({
      result: 'under',
      needsApproval: true,
    });
  });

  it('PUR-T02 TC2 compares decimals exactly', () => {
    expect(checkTolerance('0.3', '0.1').result).toBe('under');
    expect(checkTolerance('0.3', '0.30000001').result).toBe('within');
    expect(checkTolerance('0.2', '0.2100001').result).toBe('over');
  });
});

describe('accepted quantity', () => {
  it('PUR-T02 TC3 removes damaged and wrong goods', () => {
    expect(acceptedQuantity('10', [discrepancy('damaged', '2')])).toBe('8');
    expect(acceptedQuantity('10', [discrepancy('wrong_item', '1.5')])).toBe('8.5');
  });

  it('PUR-T02 TC3 removes goods that are returned or claimed', () => {
    expect(acceptedQuantity('10', [discrepancy('excess', '3', 'return')])).toBe('7');
    expect(acceptedQuantity('10', [discrepancy('excess', '3', 'claim')])).toBe('7');
  });

  it('#752 TC1 keeps the counted quantity for a short discrepancy marked claim or return', () => {
    expect(acceptedQuantity('96.500', [discrepancy('short', '3.500', 'claim')])).toBe('96.5');
    expect(acceptedQuantity('96.500', [discrepancy('short', '3.500', 'return')])).toBe('96.5');
    expect(
      acceptedQuantity('96.500', [
        discrepancy('short', '3.500', 'claim'),
        discrepancy('damaged', '2', 'return'),
      ]),
    ).toBe('94.5');
  });

  it('PUR-T02 TC3 keeps short and excess goods that are accepted or inspected', () => {
    expect(
      acceptedQuantity('10', [discrepancy('short', '2'), discrepancy('excess', '1', 'inspect')]),
    ).toBe('10');
  });

  it('PUR-T02 TC3 never goes below zero', () => {
    expect(acceptedQuantity('1', [discrepancy('damaged', '2'), discrepancy('damaged', '2')])).toBe(
      '0',
    );
  });
});

describe('line difference', () => {
  it('PUR-T02 TC4 flags a difference with no discrepancy', () => {
    expect(differenceNeedsDiscrepancy('10', '9.8', [])).toBe(true);
    expect(differenceNeedsDiscrepancy('10', '10', [])).toBe(false);
  });

  it('PUR-T02 TC4 asks for a short discrepancy when the count is under the tolerance', () => {
    expect(differenceNeedsDiscrepancy('100', '90', [discrepancy('damaged', '1')])).toBe(true);
    expect(differenceNeedsDiscrepancy('100', '90', [discrepancy('short', '10')])).toBe(false);
  });

  it('PUR-T02 TC4 accepts any discrepancy for a small shortfall or an excess', () => {
    expect(differenceNeedsDiscrepancy('100', '98', [discrepancy('damaged', '2')])).toBe(false);
    expect(differenceNeedsDiscrepancy('100', '110', [discrepancy('excess', '10')])).toBe(false);
  });
});
