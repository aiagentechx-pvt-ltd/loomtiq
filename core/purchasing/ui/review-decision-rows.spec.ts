import type { PackageIssue } from '@loomtiq/contracts';
import { describe, expect, it } from 'vitest';
import type { DiscrepancyDraft } from './discrepancy-form';
import { isBeyondTolerance } from './package-weight-row';
import { createPurchasingReceivingSample } from './purchasing-receiving-sample';
import type { ReceivingLineState } from './receiving-line';
import {
  decisionRows,
  decisionsFor,
  planBulkDecision,
  withDisposition,
  type DiscrepancyDecisionRow,
} from './review-decision-rows';

function discrepancyOf(kind: DiscrepancyDraft['kind'], quantity = '2'): DiscrepancyDraft {
  return {
    kind,
    quantity: { value: quantity, unit: 'ROLL' },
    reasonCode: 'damage_in_transit',
    disposition: 'claim',
    note: null,
    photoFileIds: [],
  };
}

function lineOf(args: { counted: string; discrepancies?: DiscrepancyDraft[] }): ReceivingLineState {
  const quantity = { value: '100', unit: 'ROLL' };
  return {
    purchaseOrderLineId: 'line-1',
    purchaseOrderNumber: 'PO-1',
    lineNumber: 1,
    variantLabel: null,
    lineId: null,
    item: { code: 'FAB-1', name: 'Poplin' },
    expectedQuantity: quantity,
    openQuantity: quantity,
    countedValue: args.counted,
    lotCode: '',
    trackedByLot: false,
    manufactureDate: null,
    expiryDate: null,
    toLocationId: 'loc-1',
    declaredUnits: [],
    discrepancies: args.discrepancies ?? [],
    toleranceResult: 'within',
    needsApproval: false,
  };
}

const packages = createPurchasingReceivingSample().receivedPackages;

function discrepancyRowsOf(line: ReceivingLineState): DiscrepancyDecisionRow[] {
  return decisionRows([line], [], []).filter((row) => row.type === 'discrepancy');
}

describe('review decision rows', () => {
  it('RCV-U9 TC1 makes a row for each discrepancy, each unresolved count and each weight beyond tolerance', () => {
    const lines = [
      lineOf({ counted: '98', discrepancies: [discrepancyOf('damaged'), discrepancyOf('short')] }),
    ];
    const beyond = packages.filter(isBeyondTolerance);

    const rows = decisionRows(lines, packages, []);

    expect(rows.map((row) => row.type)).toEqual([
      'discrepancy',
      'discrepancy',
      ...beyond.map(() => 'weight'),
    ]);
    const unresolved = decisionRows([lineOf({ counted: '96' })], [], []);
    expect(unresolved).toEqual([expect.objectContaining({ type: 'count', direction: 'short' })]);
    expect(decisionRows([lineOf({ counted: '103' })], [], [])).toEqual([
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
    expect(decisionRows([lineOf({ counted: '100.000' })], [], [])).toEqual([]);
    expect(decisionRows([lineOf({ counted: 'abc' })], [], [])).toEqual([]);
    const recorded = lineOf({ counted: '96', discrepancies: [discrepancyOf('short', '4')] });
    expect(decisionRows([recorded], [], []).map((row) => row.type)).toEqual(['discrepancy']);
  });

  it('RCV-U9 TC3 offers Allow for short and excess but not for damaged or wrong item', () => {
    expect(decisionsFor('short')).toEqual(['claim', 'accept', 'inspect', 'return']);
    expect(decisionsFor('excess')).toContain('accept');
    expect(decisionsFor('damaged')).toEqual(['claim', 'inspect', 'return']);
    expect(decisionsFor('wrong_item')).not.toContain('accept');
  });

  it('RCV-U9 TC3 refuses Allow on a damaged discrepancy and takes Return', () => {
    const line = lineOf({ counted: '98', discrepancies: [discrepancyOf('damaged')] });

    expect(withDisposition(line, 0, 'accept').discrepancies[0]?.disposition).toBe('claim');
    expect(withDisposition(line, 0, 'return').discrepancies[0]?.disposition).toBe('return');
  });

  it('RCV-U9 TC4 splits a bulk Allow into the rows it reaches and the damaged rows it skips', () => {
    const rows = decisionRows(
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

  it('RCV-U9 TC9 has no rows for a delivery with no discrepancy, no unresolved count and weights in tolerance', () => {
    const withinOnly = packages.filter((row) => !isBeyondTolerance(row));

    expect(decisionRows([lineOf({ counted: '100' })], withinOnly, [])).toEqual([]);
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

    const rows = decisionRows([lineOf({ counted: '100' })], packages, [issue]);

    it('#1752 TC1 lists it after the weights beyond tolerance', () => {
      expect(rows.at(-1)).toEqual({ type: 'packageIssue', key: `issue:${issue.issueId}`, issue });
    });

    it('#1752 TC1 never gives it a bulk decision', () => {
      const allKeys = new Set(rows.map((row) => row.key));
      expect(planBulkDecision(rows, allKeys, 'claim')).toEqual({ apply: [], skipped: [] });
    });
  });
});
