import type { PackageIssue, SupplierClaim } from '@loomtiq/contracts';
import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import { isBeyondTolerance, type ReceivedPackageRow } from './package-weight-row';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';
import type { ReceivingLineState } from './receiving-line';
import {
  confirmModeOf,
  decisionRows,
  decisionsFor,
  planBulkDecision,
  withConfirmMode,
  withDisposition,
  type DiscrepancyDecisionRow,
} from './review-decision-rows';

function discrepancyOf(
  kind: DiscrepancyDraft['kind'],
  quantity = '2',
  disposition: DiscrepancyDraft['disposition'] = 'claim',
): DiscrepancyDraft {
  return {
    kind,
    quantity: { value: quantity, unit: 'ROLL' },
    reasonCode: 'damage_in_transit',
    disposition,
    note: null,
    photoFileIds: [],
  };
}

function openClaim(value: string): SupplierClaim {
  return {
    id: 'claim-1',
    version: 1,
    status: 'open',
    supplier: { id: 'supplier-1', code: 'SUP-1', name: 'North Mills' },
    purchaseOrder: { id: 'order-1', number: 'PO-1' },
    purchaseOrderLineId: 'line-1',
    purchaseOrderLineNumber: 1,
    item: { id: 'item-1', code: 'FAB-1', name: 'Poplin' },
    goodsReceipt: { id: 'receipt-1', number: 'GRN-1' },
    closedExpectedReceiptId: null,
    kind: 'short',
    quantity: { value, unit: 'ROLL' },
    openQuantity: { value, unit: 'ROLL' },
    reasonCode: 'short_delivery',
    note: null,
    claimedOn: '2026-12-28',
  };
}

function lineOf(args: {
  counted: string;
  discrepancies?: DiscrepancyDraft[];
  lotPosition?: number;
  open?: string;
  /** What earlier claims of the order line still ask for. */
  claimedEarlier?: string;
}): ReceivingLineState {
  const quantity = { value: '100', unit: 'ROLL' };
  return {
    purchaseOrderLineId: 'line-1',
    onExpectedReceipt: true,
    purchaseOrderNumber: 'PO-1',
    lineNumber: 1,
    variantLabel: null,
    lotPosition: args.lotPosition ?? null,
    lineId: null,
    item: { code: 'FAB-1', name: 'Poplin' },
    expectedQuantity: quantity,
    openQuantity: { value: args.open ?? '100', unit: 'ROLL' },
    closedBefore: null,
    countedValue: args.counted,
    lotCode: '',
    trackedByLot: false,
    manufactureDate: null,
    expiryDate: null,
    toLocationId: 'loc-1',
    declaredUnits: [],
    openClaims: args.claimedEarlier === undefined ? [] : [openClaim(args.claimedEarlier)],
    replacesClaims: [],
    discrepancies: args.discrepancies ?? [],
    toleranceResult: 'within',
    needsApproval: false,
  };
}

const received = (kind: DiscrepancyDraft['kind']) => ({ kind, hasExpectedReceipt: true });

/** The rows of a goods receipt that has an expected receipt. */
function rowsOf(
  lines: ReceivingLineState[],
  weighed: ReceivedPackageRow[],
  issues: PackageIssue[],
) {
  return decisionRows({ lines, packages: weighed, issues, hasExpectedReceipt: true });
}

const packages = createPurchasingReceivingSample().receivedPackages;

function discrepancyRowsOf(line: ReceivingLineState): DiscrepancyDecisionRow[] {
  return rowsOf([line], [], []).filter((row) => row.type === 'discrepancy');
}

describe('review decision rows', () => {
  it('RCV-U9 TC1 makes a row for each discrepancy, each unresolved count and each weight beyond tolerance', () => {
    const lines = [
      lineOf({ counted: '98', discrepancies: [discrepancyOf('damaged'), discrepancyOf('short')] }),
    ];
    const beyond = packages.filter(isBeyondTolerance);

    const rows = rowsOf(lines, packages, []);

    expect(rows.map((row) => row.type)).toEqual([
      'discrepancy',
      'discrepancy',
      ...beyond.map(() => 'weight'),
    ]);
    const unresolved = rowsOf([lineOf({ counted: '96' })], [], []);
    expect(unresolved).toEqual([expect.objectContaining({ type: 'count', direction: 'short' })]);
    expect(rowsOf([lineOf({ counted: '103' })], [], [])).toEqual([
      expect.objectContaining({ type: 'count', direction: 'excess' }),
    ]);
  });

  it('RCV-U9 TC1 signs the variance negative for short, damaged and wrong item and positive for excess', () => {
    const rows = discrepancyRowsOf(
      lineOf({
        counted: '100',
        discrepancies: [
          discrepancyOf('short', '4'),
          discrepancyOf('excess', '3'),
          discrepancyOf('damaged', '2'),
          discrepancyOf('wrong_item', '1'),
        ],
      }),
    );

    expect(rows.map((row) => row.variance.value)).toEqual(['-4', '3', '-2', '-1']);
  });

  it('RCV-U9 TC1 asks nothing of a count that matches or a line with the discrepancy recorded', () => {
    expect(rowsOf([lineOf({ counted: '100.000' })], [], [])).toEqual([]);
    expect(rowsOf([lineOf({ counted: 'abc' })], [], [])).toEqual([]);
    const recorded = lineOf({ counted: '96', discrepancies: [discrepancyOf('short', '4')] });
    expect(rowsOf([recorded], [], []).map((row) => row.type)).toEqual(['discrepancy']);
  });

  it('#2304 TC3 asks nothing of two lots that complete the order line', () => {
    const lots = [
      lineOf({ counted: '50', lotPosition: 1 }),
      lineOf({ counted: '50', lotPosition: 2 }),
    ];

    expect(rowsOf(lots, [], [])).toEqual([]);
  });

  it('#2304 TC4 shows the shortage of two lots once, on the first lot', () => {
    const lots = [
      lineOf({ counted: '47', lotPosition: 1 }),
      lineOf({ counted: '47', lotPosition: 2 }),
    ];

    expect(rowsOf(lots, [], [])).toMatchObject([
      {
        type: 'count',
        direction: 'short',
        line: { lotPosition: 1 },
        actual: { value: '94' },
        variance: { value: '-6' },
      },
    ]);
  });

  it('#2304 takes the short discrepancy of the second lot for the whole order line', () => {
    const lots = [
      lineOf({ counted: '47', lotPosition: 1 }),
      lineOf({ counted: '47', lotPosition: 2, discrepancies: [discrepancyOf('short', '6')] }),
    ];

    expect(rowsOf(lots, [], [])).toMatchObject([
      { type: 'discrepancy', line: { lotPosition: 2 }, actual: { value: '94' } },
    ]);
  });

  describe('what is left to record', () => {
    /** The direction and quantity of each row that offers to add a discrepancy, for 100 expected. */
    const leftOf = (...lots: Parameters<typeof lineOf>[0][]) =>
      rowsOf(lots.map(lineOf), [], [])
        .filter((row) => row.type === 'count')
        .map(({ direction, variance }) => [direction, variance.value]);

    it('#2355 TC1 asks for the rest of an excess that is too small, until it covers all', () => {
      const excessOf = (quantity: string) => [discrepancyOf('excess', quantity, 'accept')];

      expect(leftOf({ counted: '120', discrepancies: excessOf('5') })).toEqual([['excess', '15']]);
      expect(leftOf({ counted: '120', discrepancies: excessOf('20') })).toEqual([]);
    });

    it('#2355 TC1 adds up the excess of all lots', () => {
      const discrepancies = [discrepancyOf('excess', '10', 'inspect')];
      const first = { counted: '60', lotPosition: 1, discrepancies };
      const second = { counted: '60', lotPosition: 2 };

      expect(leftOf(first, { ...second, discrepancies })).toEqual([]);
      expect(leftOf(first, second)).toEqual([['excess', '10']]);
    });

    it('#2355 TC2 asks for the excess over what is still open on the order line', () => {
      expect(leftOf({ counted: '100', open: '43' })).toEqual([['excess', '57']]);
      expect(leftOf({ counted: '90', open: '43' })).toEqual([
        ['short', '-10'],
        ['excess', '47'],
      ]);
    });

    it('#2355 TC3 asks for what is still missing when more was accepted as short', () => {
      const accepted = discrepancyOf('short', '43', 'accept');
      const claimed = discrepancyOf('short', '10');
      const acceptedAgain = discrepancyOf('short', '10', 'accept');

      expect(leftOf({ counted: '90', discrepancies: [accepted] })).toEqual([['short', '-10']]);
      expect(leftOf({ counted: '90', discrepancies: [accepted, claimed] })).toEqual([]);
      expect(leftOf({ counted: '90', discrepancies: [accepted, acceptedAgain] })).toEqual([]);
    });

    it('#2355 TC3 asks for the rest of a shortage that is recorded in part', () => {
      const accepted = discrepancyOf('short', '4', 'accept');
      const claimed = discrepancyOf('short', '6');

      expect(leftOf({ counted: '90', discrepancies: [accepted] })).toEqual([['short', '-6']]);
      expect(leftOf({ counted: '90', discrepancies: [accepted, claimed] })).toEqual([]);
    });

    it.each([
      discrepancyOf('damaged', '20'),
      discrepancyOf('wrong_item', '20', 'inspect'),
      discrepancyOf('excess', '20', 'return'),
    ])('#2355 TC4 asks no excess for $kind goods that are not posted', (entry) => {
      expect(leftOf({ counted: '120', discrepancies: [entry] })).toEqual([]);
    });
  });

  it('RCV-U9 TC3 offers Allow for short and excess but not for damaged or wrong item', () => {
    expect(decisionsFor(received('short'))).toContain('accept');
    expect(decisionsFor(received('excess'))).toContain('accept');
    expect(decisionsFor(received('damaged'))).toEqual(['claim', 'inspect', 'return']);
    expect(decisionsFor(received('wrong_item'))).not.toContain('accept');
  });

  it('RCV-U9 TC3 refuses Allow on a damaged discrepancy and takes Return', () => {
    const line = lineOf({ counted: '98', discrepancies: [discrepancyOf('damaged')] });

    expect(withDisposition(line, 0, 'accept').discrepancies[0]?.disposition).toBe('claim');
    expect(withDisposition(line, 0, 'return').discrepancies[0]?.disposition).toBe('return');
  });

  it('RCV-U9 TC4 splits a bulk Allow into the rows it reaches and the damaged rows it skips', () => {
    const rows = rowsOf(
      [
        lineOf({
          counted: '100',
          discrepancies: [
            discrepancyOf('short'),
            discrepancyOf('damaged'),
            discrepancyOf('excess'),
          ],
        }),
      ],
      [],
      [],
    );
    const selected = new Set(['line-1:0', 'line-1:1']);

    const plan = planBulkDecision(rows, selected, 'accept');

    expect(plan.apply.map((row) => row.key)).toEqual(['line-1:0']);
    expect(plan.skipped.map((row) => row.key)).toEqual(['line-1:1']);
    expect(planBulkDecision(rows, selected, 'return').skipped).toEqual([]);
  });

  it('#2114 TC1 offers "Keep open" last for a short row of an expected receipt', () => {
    expect(decisionsFor(received('short'))).toEqual([
      'claim',
      'accept',
      'inspect',
      'return',
      'keep_open',
    ]);
  });

  it('#2114 TC2 offers "Keep open" for no other kind, and not without an expected receipt', () => {
    for (const kind of ['excess', 'damaged', 'wrong_item'] as const) {
      expect(decisionsFor(received(kind))).not.toContain('keep_open');
    }
    expect(decisionsFor({ kind: 'short', hasExpectedReceipt: false })).toEqual([
      'claim',
      'accept',
      'inspect',
      'return',
    ]);
  });

  it('#2114 TC4 keeps only the selected short rows open, and leaves the excess row as it was', () => {
    const rows = rowsOf(
      [
        lineOf({
          counted: '98',
          discrepancies: [discrepancyOf('short'), discrepancyOf('excess')],
        }),
      ],
      [],
      [],
    );

    const plan = planBulkDecision(rows, new Set(rows.map(({ key }) => key)), 'keep_open');

    expect(plan.apply.map(({ issue }) => issue)).toEqual(['short']);
    expect(plan.skipped.map(({ issue }) => issue)).toEqual(['excess']);
  });

  it('#2116 TC3 TC4 changes the decision of the shortages alone', () => {
    const line = lineOf({
      counted: '98',
      discrepancies: [
        discrepancyOf('short'),
        { ...discrepancyOf('short'), disposition: 'accept' },
        discrepancyOf('excess'),
        discrepancyOf('damaged'),
        discrepancyOf('wrong_item'),
      ],
    });
    const decisionsOf = (changed: ReceivingLineState) =>
      changed.discrepancies.map(({ disposition }) => disposition);
    const partial = withConfirmMode(line, 'partial');

    expect(decisionsOf(partial)).toEqual(['keep_open', 'keep_open', 'claim', 'claim', 'claim']);
    expect(decisionsOf(withConfirmMode(partial, 'full'))).toEqual(Array(5).fill('claim'));
    expect(decisionsOf(withConfirmMode(line, 'full'))).toEqual(decisionsOf(line));
  });

  it('#2116 TC5 reads the way to confirm from the decisions', () => {
    const line = lineOf({
      counted: '96',
      discrepancies: [discrepancyOf('short'), discrepancyOf('short')],
    });

    expect(confirmModeOf([line])).toBe('full');
    expect(confirmModeOf([withDisposition(line, 0, 'keep_open')])).toBeNull();
    expect(confirmModeOf([withConfirmMode(line, 'partial')])).toBe('partial');
  });

  it('#2306 TC3 shows a line that only the draft names, and never keeps it open', () => {
    const expected = lineOf({ counted: '98', discrepancies: [discrepancyOf('short')] });
    const draftOnly = {
      ...expected,
      purchaseOrderLineId: 'line-2',
      onExpectedReceipt: false,
    };
    const lines = [expected, draftOnly].map((line) => withConfirmMode(line, 'partial'));

    const rows = rowsOf(lines, [], []).filter((row) => row.type === 'discrepancy');

    expect(rows.map(({ disposition }) => disposition)).toEqual(['keep_open', 'claim']);
    expect(rows.map(({ choices }) => choices.includes('keep_open'))).toEqual([true, false]);
    expect(confirmModeOf(lines)).toBe('partial');
  });

  it('RCV-U9 TC9 has no rows for a delivery with no discrepancy, no unresolved count and weights in tolerance', () => {
    const withinOnly = packages.filter((row) => !isBeyondTolerance(row));

    expect(rowsOf([lineOf({ counted: '100' })], withinOnly, [])).toEqual([]);
  });

  describe('with a flagged package', () => {
    const issue: PackageIssue = {
      issueId: '0199b2a0-7c31-7abc-8def-140000000001',
      packageId: '0199b2a0-7c31-7abc-8def-120000000002',
      packageCode: 'PKG-000002',
      packageLabel: 'SUP-PKG-002',
      reason: { code: 'torn', label: 'Torn' },
      photoFileIds: [],
      flaggedAt: '2026-12-01T08:00:00.000Z',
      flaggedBy: { id: '0199b2a0-7c31-7abc-8def-000000000001', name: 'Receiver' },
    };

    const rows = rowsOf([lineOf({ counted: '100' })], packages, [issue]);

    it('#1752 TC1 lists it after the weights beyond tolerance', () => {
      expect(rows.at(-1)).toEqual({ type: 'packageIssue', key: `issue:${issue.issueId}`, issue });
    });

    it('#1752 TC1 never gives it a bulk decision', () => {
      const allKeys = new Set(rows.map((row) => row.key));
      expect(planBulkDecision(rows, allKeys, 'claim')).toEqual({ apply: [], skipped: [] });
    });
  });
});

describe('claiming a shortage that an earlier claim asks for', () => {
  /** What the review offers for 10 missing of 100, allowed so far; the order line has 110 open. */
  const offered = (claimedEarlier?: string) => {
    const discrepancies = [discrepancyOf('short', '10', 'accept')];
    const [row] = rowsOf(
      [lineOf({ counted: '90', open: '110', discrepancies, claimedEarlier })],
      [],
      [],
    );
    return row?.type === 'discrepancy' ? row.choices : null;
  };

  it('#2417 TC7 offers no claim for more than is missing less the open claims', () => {
    expect(offered('11')).toEqual(['accept', 'inspect', 'return', 'keep_open']);
  });

  it('#2417 TC7 offers a claim for what no earlier claim asks for', () => {
    expect(offered('10')).toContain('claim');
    expect(offered()).toContain('claim');
  });

  it('#2417 TC7 keeps a claim that was chosen before', () => {
    const discrepancies = [discrepancyOf('short', '10')];
    const line = lineOf({ counted: '90', discrepancies, claimedEarlier: '100' });
    expect(rowsOf([line], [], [])).toMatchObject([{ choices: expect.arrayContaining(['claim']) }]);
  });
});
