import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import { draftLineFromInput } from './memory-receiving-helpers';
import {
  createPartReceivedSample,
  createPurchasingReceivingSample,
  receivingSampleIds,
} from './purchasing-receiving-sample';
import { lineEditors } from './receiving-line-editors';
import type { ReceivingLineState } from './receiving-line';
import { linesFromExpected, startingLines, withTolerance } from './receiving-draft';
import { receivingStepStates } from './receiving-steps';
import { partToleranceResult } from './receiving-tolerance';
import { withDisposition } from './review-decision-rows';

const pieces = (value: string) => ({ value, unit: 'PCS' });

function shortOf(value: string, disposition: DiscrepancyDraft['disposition']): DiscrepancyDraft {
  return {
    kind: 'short',
    quantity: pieces(value),
    reasonCode: 'damage_in_transit',
    disposition,
    note: null,
    photoFileIds: [],
  };
}

/** The line of the sample delivery: its order line open for 100, the packing list expecting less. */
function screenLine(change: Partial<ReceivingLineState>): ReceivingLineState {
  const sample = createPurchasingReceivingSample();
  const orders = new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]);
  const [line] = linesFromExpected(sample.expectedReceipt, orders, receivingSampleIds.location);
  if (!line) throw new Error('The sample has no line.');
  const row = { ...line, ...change };
  return withTolerance(row, [row]);
}

interface PartCase {
  orderLineOpen: string;
  stillExpected: string | null;
  counted: string;
  keptOpen: string;
  /** What earlier parts closed of the 100 declared. */
  closed?: string;
  /** What earlier parts recorded as damaged of the 100 declared. */
  damagedBefore?: string;
  /** What this part records as damaged. */
  damaged?: string;
}

/** The discrepancies of a part: what it keeps open, and what it sends back as damaged. */
function discrepanciesOf({ keptOpen, damaged = '0' }: PartCase): DiscrepancyDraft[] {
  const damagedGoods: DiscrepancyDraft = { ...shortOf(damaged, 'return'), kind: 'damaged' };
  return [shortOf(keptOpen, 'keep_open'), damagedGoods];
}

/** The line as the in-memory server judges the same part. */
function memoryLine(part: PartCase) {
  const sample = createPurchasingReceivingSample();
  const [orderLine] = sample.purchaseOrder.lines;
  const [expectedLine] = sample.expectedReceipt.lines;
  if (!orderLine || !expectedLine) throw new Error('The sample has no line.');
  orderLine.openQuantity = pieces(part.orderLineOpen);
  if (part.stillExpected !== null) {
    expectedLine.progress = {
      declared: pieces('100'),
      stillExpected: pieces(part.stillExpected),
      closed: pieces(part.closed ?? '0'),
      damagedOrWrong: pieces(part.damagedBefore ?? '0'),
    };
  }
  const lineInput = {
    lineId: null,
    purchaseOrderLineId: orderLine.lineId,
    toLocationId: receivingSampleIds.location,
    countedQuantity: pieces(part.counted),
    lot: null,
    units: [],
    discrepancies: discrepanciesOf(part),
  };
  return draftLineFromInput({
    lineInput,
    draftLines: [lineInput],
    index: 0,
    found: { order: sample.purchaseOrder, line: orderLine },
    expected: part.stillExpected === null ? undefined : sample.expectedReceipt,
    nextDiscrepancy: () => 1,
    nextLine: () => 1,
  });
}

function mirrorResult(part: PartCase) {
  return partToleranceResult({
    orderLineOpen: pieces(part.orderLineOpen),
    stillExpected: part.stillExpected === null ? null : pieces(part.stillExpected),
    closedBefore: {
      declared: pieces('100'),
      closed: pieces(part.closed ?? '0'),
      damagedOrWrong: pieces(part.damagedBefore ?? '0'),
    },
    countedValue: part.counted,
    discrepancies: [shortOf(part.keptOpen, 'keep_open')],
  });
}

describe('how the receiving screen judges a part', () => {
  it('#2113 TC6 accepts a full packing list for part of an order line and does not ask for a discrepancy', () => {
    const line = screenLine({ expectedQuantity: pieces('40'), countedValue: '40' });

    expect(line).toMatchObject({ toleranceResult: 'within', needsApproval: false });
    expect(
      receivingStepStates({
        hasGateVisit: true,
        confirmedNumber: null,
        lines: [line],
        unloadingState: 'completed',
      }),
    ).toMatchObject({ resolve: 'done', confirm: 'current' });
  });

  it('#2113 TC7 counts a quantity kept open as arrived', () => {
    const expectedQuantity = pieces('86');

    expect(
      screenLine({
        expectedQuantity,
        countedValue: '82',
        discrepancies: [shortOf('4', 'keep_open')],
      }).toleranceResult,
    ).toBe('within');
    expect(screenLine({ expectedQuantity, countedValue: '70' }).toleranceResult).toBe('under');
  });

  it('#2113 TC7 judges the line again when the kept row is claimed instead', () => {
    const kept = screenLine({
      expectedQuantity: pieces('86'),
      countedValue: '80',
      discrepancies: [shortOf('6', 'keep_open')],
    });
    let lines = [kept];
    const editors = lineEditors(
      lines,
      (update) => {
        lines = update(lines);
      },
      {
        setShortLifeRefusal: () => undefined,
        setDiscrepancyRowKey: () => undefined,
        keepPhotos: () => undefined,
      },
    );

    editors.setDisposition(kept.purchaseOrderLineId, 0, 'claim');

    expect(kept.toleranceResult).toBe('within');
    expect(lines[0]).toMatchObject({ toleranceResult: 'under', needsApproval: true });
  });

  it('#2114 TC7 needs a second person once the kept part of a shortage is claimed too', () => {
    const line = screenLine({
      expectedQuantity: pieces('86'),
      countedValue: '80',
      discrepancies: [shortOf('4', 'keep_open'), shortOf('2', 'claim')],
    });

    expect(line).toMatchObject({ toleranceResult: 'within', needsApproval: false });
    const claimed = withDisposition(line, 0, 'claim');
    expect(withTolerance(claimed, [claimed])).toMatchObject({
      toleranceResult: 'under',
      needsApproval: true,
    });
  });

  it('#2182 asks for a second person when the shortages of earlier parts add up beyond the tolerance', () => {
    const second = { expectedQuantity: pieces('80'), countedValue: '77' };
    const closedBefore = {
      declared: pieces('100'),
      closed: pieces('3'),
      damagedOrWrong: pieces('0'),
    };

    expect(screenLine({ ...second, closedBefore })).toMatchObject({ needsApproval: true });
    expect(screenLine({ ...second, closedBefore: null })).toMatchObject({ needsApproval: false });
  });

  it('#2113 TC8 judges too much against the order line', () => {
    const expectedQuantity = pieces('40');

    expect(screenLine({ expectedQuantity, countedValue: '106' }).toleranceResult).toBe('over');
    expect(screenLine({ expectedQuantity, countedValue: '104' }).toleranceResult).toBe('within');
  });

  it('#2113 TC9 judges a line no expected receipt names against the order line alone', () => {
    const unnamed = { orderLineOpen: '100', stillExpected: null, keptOpen: '50' };

    expect(mirrorResult({ ...unnamed, counted: '50' })).toBe('under');
    expect(mirrorResult({ ...unnamed, counted: '96' })).toBe('within');
  });

  it('does not ask for approval while the count is not a number yet', () => {
    expect(screenLine({ countedValue: 'abc' })).toMatchObject({
      toleranceResult: 'within',
      needsApproval: false,
    });
  });

  // The same figures as the server's rule in tests/receipt-rules.spec.ts, so the twins cannot drift.
  it.each([
    { stillExpected: null, counted: '94.999999', result: 'under' },
    { stillExpected: null, counted: '95', result: 'within' },
    { stillExpected: null, counted: '105', result: 'within' },
    { stillExpected: null, counted: '105.000001', result: 'over' },
    { stillExpected: null, counted: '50', keptOpen: '50', result: 'under' },
    { stillExpected: '40', counted: '40', result: 'within' },
    { stillExpected: '86', counted: '82', keptOpen: '4', result: 'within' },
    { stillExpected: '86', counted: '80', keptOpen: '2', result: 'within' },
    { stillExpected: '86', counted: '70', result: 'under' },
    { stillExpected: '40', counted: '106', result: 'over' },
    { stillExpected: '40', counted: '104', result: 'within' },
    { stillExpected: '40', counted: '45', result: 'within' },
    { stillExpected: '100', counted: '90', keptOpen: '5', result: 'within' },
    { stillExpected: '100', counted: '89.99', keptOpen: '5', result: 'under' },
    { orderLineOpen: '10', stillExpected: '0', counted: '5', result: 'within' },
    { orderLineOpen: '10', stillExpected: '0', counted: '11', result: 'over' },
    { stillExpected: '86', counted: '70', keptOpen: '10', result: 'under' },
    { orderLineOpen: '86', stillExpected: '86', counted: '82', keptOpen: '20', result: 'within' },
    { stillExpected: '80', counted: '77', closed: '3', result: 'under' },
    { stillExpected: '80', counted: '78', closed: '3', result: 'within' },
    { stillExpected: '80', counted: '80', closed: '10', result: 'within' },
    { stillExpected: '80', counted: '77', keptOpen: '3', closed: '3', result: 'within' },
  ])(
    '#2113 TC10 judges $counted counted, $keptOpen kept open of $stillExpected, $closed closed before, as the server does: $result',
    ({ result, orderLineOpen = '100', keptOpen = '0', closed = '0', stillExpected, counted }) => {
      const part = { orderLineOpen, stillExpected, counted, keptOpen, closed };

      expect(mirrorResult(part)).toBe(result);
      expect(memoryLine(part).toleranceCheck.result).toBe(result);
    },
  );

  it.each([
    {
      situation: '4 short and 4 damaged of 86',
      stillExpected: '86',
      counted: '82',
      damaged: '4',
      needsApproval: true,
    },
    {
      situation: '2 short and 2 damaged of 86',
      stillExpected: '86',
      counted: '84',
      damaged: '2',
      needsApproval: false,
    },
    {
      situation: '4 kept open and 4 damaged of 86',
      stillExpected: '86',
      counted: '82',
      keptOpen: '4',
      damaged: '4',
      needsApproval: false,
    },
    {
      situation: '3 damaged after 3 of 100',
      stillExpected: '75',
      counted: '75',
      damaged: '3',
      damagedBefore: '3',
      needsApproval: true,
    },
    {
      situation: '3 damaged after 2 of 100',
      stillExpected: '75',
      counted: '75',
      damaged: '3',
      damagedBefore: '2',
      needsApproval: false,
    },
    {
      situation: '3 damaged after 3 short of 100',
      stillExpected: '80',
      counted: '80',
      damaged: '3',
      closed: '3',
      needsApproval: true,
    },
    {
      situation: 'nothing lost after 10 damaged',
      stillExpected: '50',
      counted: '50',
      damagedBefore: '10',
      needsApproval: false,
    },
    {
      situation: '1 short after 5 damaged of 100',
      stillExpected: '50',
      counted: '49',
      damagedBefore: '5',
      needsApproval: true,
    },
  ])(
    '#2390 TC5 page and server alike, $situation needs a second person: $needsApproval',
    ({ needsApproval, keptOpen = '0', ...rest }) => {
      const part = { orderLineOpen: rest.stillExpected, keptOpen, ...rest };
      const onPage = screenLine({
        openQuantity: pieces(part.orderLineOpen),
        expectedQuantity: pieces(part.stillExpected),
        countedValue: part.counted,
        discrepancies: discrepanciesOf(part),
        closedBefore: {
          declared: pieces('100'),
          closed: pieces(part.closed ?? '0'),
          damagedOrWrong: pieces(part.damagedBefore ?? '0'),
        },
      });

      expect(onPage.needsApproval).toBe(needsApproval);
      expect(memoryLine(part).needsApproval).toBe(needsApproval);
    },
  );

  it.each(['abc', '1,5', ''])(
    '#2390 TC5 does not fail on the count "%s" of a line with damaged goods',
    (countedValue) => {
      const damaged: DiscrepancyDraft = { ...shortOf('6', 'return'), kind: 'damaged' };

      expect(() => screenLine({ countedValue, discrepancies: [damaged] })).not.toThrow();
    },
  );
});

describe('the lines of a draft for the next part', () => {
  const linesOf = (sample: ReturnType<typeof createPartReceivedSample>) =>
    startingLines(
      {
        expected: sample.expectedReceipt,
        orders: new Map([[sample.purchaseOrder.id, sample.purchaseOrder]]),
        draft: null,
        openClaims: [],
      },
      receivingSampleIds.location,
    );

  it('#2113 TC1 start from what is still expected', () => {
    expect(linesOf(createPartReceivedSample())).toMatchObject([
      { expectedQuantity: pieces('4'), countedValue: '4', toleranceResult: 'within' },
    ]);
  });

  it('#2113 TC2 leave out a line with nothing still expected', () => {
    const sample = createPartReceivedSample();
    for (const line of sample.expectedReceipt.lines) {
      line.progress = { declared: line.quantity, stillExpected: pieces('0.000') };
    }

    expect(linesOf(sample)).toEqual([]);
  });

  it('#2113 TC3 TC4 are the declared lines before a part arrived and from an older server', () => {
    const olderServer = createPurchasingReceivingSample();
    const noPartYet = createPurchasingReceivingSample();
    for (const line of olderServer.expectedReceipt.lines) line.progress = null;
    for (const line of noPartYet.expectedReceipt.lines) {
      line.progress = { declared: line.quantity, stillExpected: line.quantity };
    }

    expect(linesOf(olderServer)).toMatchObject([
      { expectedQuantity: pieces('100.000'), countedValue: '100.000' },
    ]);
    expect(linesOf(noPartYet)).toEqual(linesOf(olderServer));
  });
});
