import {
  acceptedQuantity,
  claimableShortage,
  checkReceiptTolerance,
  checkClosedShortageTolerance,
  checkLossTolerance,
  checkTolerance,
  checkUsableTolerance,
  differenceNeedsDiscrepancy,
  dueQuantity,
  recordableExcess,
  recordedExcess,
  unclaimedDue,
  unexplainedExcess,
  type DiscrepancyLine,
  type ReceiptToleranceInput,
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

/** An order line open for 100 of which the packing list still expects 86, unless the case says otherwise. */
function judge(receipt: Partial<ReceiptToleranceInput>) {
  return checkReceiptTolerance({
    orderLineOpen: '100',
    stillExpected: '86',
    counted: '86',
    keptOpen: '0',
    ...receipt,
  });
}

const within = { result: 'within', needsApproval: false };
const under = { result: 'under', needsApproval: true };
const over = { result: 'over', needsApproval: true };

describe('tolerance of a part', () => {
  it.each([
    '0',
    '1',
    '50',
    '90',
    '94',
    '94.99',
    '94.999999',
    '95',
    '95.000001',
    '95.01',
    '99',
    '100',
    '101',
    '104.99',
    '104.999999',
    '105',
    '105.000001',
    '105.01',
    '110',
    '200',
  ])('#2089 TC1 TC9 judges %s against the order line when no packing list names it', (counted) => {
    expect(judge({ stillExpected: null, counted })).toEqual(checkTolerance('100', counted));
  });

  it('#2096 TC5 does not count a quantity kept open when no packing list names the line', () => {
    expect(judge({ stillExpected: null, counted: '50', keptOpen: '50' })).toMatchObject(under);
  });

  it('#2089 TC2 accepts a full packing list for part of an order line', () => {
    expect(judge({ stillExpected: '40', counted: '40' })).toMatchObject(within);
  });

  it('#2089 TC3 counts a quantity kept open as arrived', () => {
    expect(judge({ counted: '82', keptOpen: '4' })).toMatchObject(within);
  });

  it('#2089 TC4 judges a shortage by what is counted and kept open together', () => {
    expect(judge({ counted: '80', keptOpen: '2' })).toMatchObject(within);
    expect(judge({ counted: '70' })).toMatchObject(under);
  });

  it('#2089 TC5 judges too much against the order line', () => {
    expect(judge({ stillExpected: '40', counted: '106' })).toMatchObject(over);
    expect(judge({ stillExpected: '40', counted: '104' })).toMatchObject(within);
  });

  it('#2089 TC6 accepts more than the packing list within the order line', () => {
    expect(judge({ stillExpected: '40', counted: '45' })).toMatchObject(within);
  });

  it('#2089 TC7 accepts a part exactly on the lower limit', () => {
    expect(judge({ stillExpected: '100', counted: '90', keptOpen: '5' })).toMatchObject(within);
    expect(judge({ stillExpected: '100', counted: '89.99', keptOpen: '5' })).toMatchObject(under);
  });

  it('#2089 TC8 judges goods of a line with nothing still expected against the order line', () => {
    const nothingExpected = { orderLineOpen: '10', stillExpected: '0' };

    expect(judge({ ...nothingExpected, counted: '5' })).toMatchObject(within);
    expect(judge({ ...nothingExpected, counted: '11' })).toMatchObject(over);
  });

  it('#2089 TC10 needs a second person when the shortage not kept open is beyond the limit', () => {
    expect(judge({ counted: '70', keptOpen: '10' })).toMatchObject(under);
  });

  it('does not count a quantity kept open towards the upper limit', () => {
    expect(judge({ orderLineOpen: '86', counted: '82', keptOpen: '20' })).toMatchObject(within);
  });
});

describe('tolerance of the shortages closed on a line', () => {
  it('#2089 TC11 needs a second person for more than 5 percent of the declared quantity', () => {
    const firstClosing = { declared: '86', alreadyClosed: '0' };

    expect(checkClosedShortageTolerance({ ...firstClosing, closing: '4.3' })).toMatchObject(within);
    expect(checkClosedShortageTolerance({ ...firstClosing, closing: '4.31' })).toMatchObject(under);
  });

  it('#2089 TC12 judges the sum of the shortages closed on the line', () => {
    const laterClosing = { declared: '86', alreadyClosed: '3' };

    expect(checkClosedShortageTolerance({ ...laterClosing, closing: '2' })).toMatchObject(under);
    expect(checkClosedShortageTolerance({ ...laterClosing, closing: '1' })).toMatchObject(within);
  });

  it('#2182 needs a second person at the second of two parts that each leave 3 of 100 short', () => {
    const line = { declared: '100', closing: '3' };

    expect(checkClosedShortageTolerance({ ...line, alreadyClosed: '0' })).toMatchObject(within);
    expect(checkClosedShortageTolerance({ ...line, alreadyClosed: '3' })).toMatchObject(under);
  });

  it('#2182 needs none when nothing more is closed, whatever was closed before', () => {
    expect(
      checkClosedShortageTolerance({ declared: '100', alreadyClosed: '10', closing: '0' }),
    ).toMatchObject(within);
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
    expect(differenceNeedsDiscrepancy('10', { counted: '9.8', discrepancies: [] })).toBe(true);
    expect(differenceNeedsDiscrepancy('10', { counted: '10', discrepancies: [] })).toBe(false);
  });

  it('PUR-T02 TC4 asks for a short discrepancy when the count is under the tolerance', () => {
    expect(
      differenceNeedsDiscrepancy('100', {
        counted: '90',
        discrepancies: [discrepancy('damaged', '1')],
      }),
    ).toBe(true);
    expect(
      differenceNeedsDiscrepancy('100', {
        counted: '90',
        discrepancies: [discrepancy('short', '10')],
      }),
    ).toBe(false);
  });

  it('PUR-T02 TC4 accepts any discrepancy for a small difference', () => {
    expect(
      differenceNeedsDiscrepancy('100', {
        counted: '98',
        discrepancies: [discrepancy('damaged', '2')],
      }),
    ).toBe(false);
    expect(
      differenceNeedsDiscrepancy('100', {
        counted: '102',
        discrepancies: [discrepancy('damaged', '2')],
      }),
    ).toBe(false);
  });

  /** Whether one discrepancy leaves it unexplained that too much would be accepted. */
  const isUnexplained = (expected: string, counted: string, entry: DiscrepancyLine) =>
    unexplainedExcess(expected, { counted, discrepancies: [entry] }) !== '0';

  it('#2308 TC7 asks for an excess discrepancy when too much would be accepted', () => {
    expect(isUnexplained('100', '110', discrepancy('excess', '10'))).toBe(false);
    expect(isUnexplained('100', '110', discrepancy('short', '6'))).toBe(true);
    expect(isUnexplained('0', '80', discrepancy('short', '6'))).toBe(true);
    expect(isUnexplained('0', '86', discrepancy('damaged', '1'))).toBe(true);
    expect(isUnexplained('100', '110', discrepancy('wrong_item', '1'))).toBe(true);
  });

  it('#2347 TC1 TC2 needs an excess as large as what would be accepted above the limit', () => {
    expect(isUnexplained('86', '100', discrepancy('excess', '13.999'))).toBe(true);
    expect(isUnexplained('86', '100', discrepancy('excess', '14'))).toBe(false);
    expect(isUnexplained('86', '100', discrepancy('excess', '14', 'inspect'))).toBe(false);
  });

  it('#2359 TC3 says how much excess is still to be recorded', () => {
    const discrepancies = [discrepancy('excess', '4')];
    expect(unexplainedExcess('86', { counted: '100', discrepancies })).toBe('10');
  });

  it.each([
    { expected: '86', open: '84', due: '84' },
    { expected: '43', open: '86', due: '43' },
  ])('#2359 TC1 takes $due as due of $expected expected and $open open', (line) => {
    expect(dueQuantity(line.expected, line.open)).toBe(line.due);
  });

  it.each([
    { counted: '80', claimable: '6' },
    { counted: '86', claimable: '0' },
    { counted: '90', claimable: '0' },
  ])('#2348 TC1 TC2 lets $claimable be claimed of 86 when $counted came', (part) => {
    expect(claimableShortage('86', { counted: part.counted, discrepancies: [] })).toBe(
      part.claimable,
    );
  });

  it('#2348 leaves what is kept open out of what can be claimed', () => {
    const discrepancies = [discrepancy('short', '4', 'keep_open')];
    expect(claimableShortage('86', { counted: '80', discrepancies })).toBe('2');
  });

  it.each([
    { openClaims: '0', unclaimed: '50' },
    { openClaims: '10', unclaimed: '50' },
    { openClaims: '15', unclaimed: '45' },
    { openClaims: '70', unclaimed: '0' },
  ])(
    '#2414 TC3 leaves $unclaimed of 50 due when 60 are open and $openClaims of them claimed',
    ({ openClaims, unclaimed }) => {
      expect(unclaimedDue('50', { open: '60', openClaims })).toBe(unclaimed);
    },
  );

  /** What can be claimed as short of 86 due. */
  const claimableOf = (counted: string, ...discrepancies: DiscrepancyLine[]) =>
    claimableShortage('86', { counted, discrepancies });

  it.each(['damaged', 'wrong_item'])(
    '#2359 TC2 #2364 TC1 lets the goods of a %s entry be claimed as short only when it is not claimed',
    (kind) => {
      expect(claimableOf('86', discrepancy(kind, '6', 'claim'))).toBe('0');
      expect(claimableOf('86', discrepancy(kind, '6', 'return'))).toBe('6');
    },
  );

  it.each(['return', 'claim'])(
    '#2364 TC1 lets nothing be claimed as short for an excess with the decision %s',
    (disposition) => {
      expect(claimableOf('86', discrepancy('excess', '3', disposition))).toBe('0');
      expect(claimableOf('89', discrepancy('excess', '6', disposition))).toBe('0');
    },
  );

  it.each(['return', 'claim'])(
    '#2364 TC2 takes no excess with the decision %s off the good pieces that came',
    (disposition) => {
      const excess = discrepancy('excess', '14', disposition);
      expect(claimableOf('100', excess, discrepancy('damaged', '10', 'return'))).toBe('0');

      const smallExcess = discrepancy('excess', '3', disposition);
      expect(claimableOf('89', smallExcess, discrepancy('damaged', '3', 'return'))).toBe('0');
    },
  );

  it('#2359 lets no more than what is due be claimed when more is damaged than was counted', () => {
    expect(claimableOf('3', discrepancy('damaged', '5', 'return'))).toBe('86');
  });

  it.each([
    { counted: '100', recordable: '14' },
    { counted: '86', recordable: '0' },
    { counted: '80', recordable: '0' },
  ])('#2371 TC1 TC2 lets $recordable be on record as excess of $counted for 86', (line) => {
    expect(recordableExcess('86', { counted: line.counted, discrepancies: [] })).toBe(
      line.recordable,
    );
  });

  it.each(['return', 'claim'])(
    '#2386 TC1 takes damaged goods with the decision %s out of what can be excess',
    (disposition) => {
      const recordableWithDamaged = (counted: string, quantity: string) =>
        recordableExcess('86', {
          counted,
          discrepancies: [discrepancy('damaged', quantity, disposition)],
        });
      expect(recordableWithDamaged('90', '4')).toBe('0');
      expect(recordableWithDamaged('100', '10')).toBe('4');
    },
  );

  it.each([
    { due: '100', damaged: '5', needsApproval: false },
    { due: '100', damaged: '5.001', needsApproval: true },
    { due: '86', damaged: '86', needsApproval: true },
    { due: '0', damaged: '0', needsApproval: false },
    { due: '0', damaged: '1', needsApproval: true },
  ])(
    '#2386 TC2 with $damaged damaged of $due due needs a second person: $needsApproval',
    ({ due, damaged, needsApproval }) => {
      const complete = { counted: due, keptOpen: '0', damagedOrWrong: damaged };
      expect(checkUsableTolerance(due, complete).needsApproval).toBe(needsApproval);
    },
  );

  it.each([
    { counted: '82', keptOpen: '0', damagedOrWrong: '4', needsApproval: true },
    { counted: '84', keptOpen: '0', damagedOrWrong: '2', needsApproval: false },
    { counted: '82', keptOpen: '4', damagedOrWrong: '4', needsApproval: false },
    { counted: '96', keptOpen: '0', damagedOrWrong: '10', needsApproval: true },
  ])(
    '#2390 TC1 with $counted counted of 86, $keptOpen kept open and $damagedOrWrong damaged needs a second person: $needsApproval',
    ({ needsApproval, ...count }) => {
      expect(checkUsableTolerance('86', count).needsApproval).toBe(needsApproval);
    },
  );

  it.each([
    { closing: '0', damagedOrWrong: '3', needsApproval: true },
    { closing: '3', damagedOrWrong: '0', needsApproval: true },
    { closing: '1', damagedOrWrong: '0', needsApproval: false },
    { closing: '0', damagedOrWrong: '0', needsApproval: false },
  ])(
    '#2390 TC3 with 2 short and 2 damaged of 100 before, $closing short and $damagedOrWrong damaged need a second person: $needsApproval',
    ({ needsApproval, ...lostNow }) => {
      const before = { declared: '100', alreadyClosed: '2', alreadyDamagedOrWrong: '2' };
      expect(checkLossTolerance({ ...before, ...lostNow }).needsApproval).toBe(needsApproval);
    },
  );

  it('#2371 TC2 adds up the excess entries, whatever is decided about them', () => {
    const decisions = ['accept', 'inspect', 'return', 'claim'];
    const excess = decisions.map((disposition) => discrepancy('excess', '1.5', disposition));
    expect(recordedExcess([...excess, discrepancy('damaged', '4', 'return')])).toBe('6');
  });

  it('#2347 TC4 takes no returned excess as the reason for what is still accepted', () => {
    expect(isUnexplained('86', '100', discrepancy('excess', '1', 'return'))).toBe(true);
    expect(isUnexplained('86', '100', discrepancy('excess', '14', 'return'))).toBe(false);
  });

  it('#2347 TC5 asks for no excess within the upper limit', () => {
    expect(isUnexplained('100', '105', discrepancy('damaged', '0.001'))).toBe(false);
  });

  it('#2308 TC9 asks for no excess when wrong or damaged goods are all that is too much', () => {
    expect(isUnexplained('100', '110', discrepancy('wrong_item', '10'))).toBe(false);
    expect(isUnexplained('100', '110', discrepancy('damaged', '10'))).toBe(false);
    expect(isUnexplained('40', '60', discrepancy('wrong_item', '20'))).toBe(false);
  });
});
