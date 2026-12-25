import type { ReceivingMeasures } from '@loomtiq/contracts';
import type { StateShare } from '@loomtiq/inventory/ui';
import { translate } from '@loomtiq/ui/shell';
import {
  decisionRows,
  dockToStockRows,
  firstPassRows,
  pipelineRows,
  postingsRows,
  recordAccuracyRows,
  sameDayRows,
  stockByStateRows,
  stockOnHoldRows,
  weekRows,
} from './executive-export-rows';
import { receivingSample } from './receiving-sample';

describe('executive export rows', () => {
  it('#1285 TC1 #1382 TC2 gives the dock-to-stock hours of both periods, the target, and the receipts that wait', () => {
    expect(dockToStockRows(translate, receivingSample)).toEqual([
      { measure: 'Dock-to-stock (median)', value: '31.5', unit: 'h', previous: '27.3' },
      { measure: 'Dock-to-stock target', value: '24', unit: 'h' },
      { measure: 'Receipts still in inspection', value: '3', unit: 'receipts' },
    ]);
  });

  it('#1285 TC1 leaves the value empty when nothing was measured, and says nothing of receipts that wait when none does', () => {
    const idle = { medianMinutes: null, receiptCount: 0, waitingCount: 0 };
    const quiet: ReceivingMeasures = {
      ...receivingSample,
      dockToStock: { current: idle, previous: idle },
    };

    expect(dockToStockRows(translate, quiet)).toEqual([
      { measure: 'Dock-to-stock (median)', value: '', unit: 'h', previous: '' },
      { measure: 'Dock-to-stock target', value: '24', unit: 'h' },
    ]);
  });

  it('#1285 TC1 gives each share as a percentage with the one of the period before', () => {
    const passed = {
      current: { passed: 9, decided: 10 },
      previous: { passed: 4, decided: 5 },
    };
    const matched = {
      current: { matchedLines: 199, countedLines: 200 },
      previous: { matchedLines: 0, countedLines: 0 },
    };

    expect([
      ...sameDayRows(translate, receivingSample),
      ...firstPassRows(translate, { firstPass: passed }),
      ...recordAccuracyRows(translate, { accuracy: matched }),
    ]).toEqual([
      { measure: 'Receipts confirmed same day', value: '78.0', unit: '%', previous: '72.0' },
      { measure: 'First-pass inspection yield', value: '90.0', unit: '%', previous: '80.0' },
      { measure: 'Record accuracy', value: '99.5', unit: '%', previous: '' },
    ]);
  });

  it('#1285 TC1 gives the share of stock on hold without a period before', () => {
    const stock = {
      stockLines: 200,
      heldStockLines: 9,
      packagesInInspection: 0,
      packagesAwaitingPutAway: 0,
    };

    expect(stockOnHoldRows(translate, stock)).toEqual([
      { measure: 'Stock on hold', value: '4.5', unit: '%' },
    ]);
  });

  it('#1285 TC1 gives the share of each state, and says that it is of all branches', () => {
    const available: StateShare = {
      stateKey: 'available',
      label: 'Available',
      tone: 'teal',
      percent: 94.6,
      shownPercent: '94.6',
    };

    expect(stockByStateRows(translate, [available])).toEqual([
      { measure: 'Available', value: '94.6', unit: '%' },
      { measure: 'Every stock line has one state. All your branches.', value: '', unit: '' },
    ]);
  });

  it('#1285 TC1 says that there is no stock instead of giving shares', () => {
    expect(stockByStateRows(translate, [])).toEqual([
      { measure: translate('inventory.home.empty'), value: '', unit: '' },
    ]);
  });

  it('#1285 TC1 gives the packages of each stage, then the notes of the card', () => {
    const rows = pipelineRows(translate, {
      stages: [{ name: 'In inspection', packages: 1494 }],
      notes: ['Arrivals are left out.'],
    });

    expect(rows).toEqual([
      { measure: 'In inspection', value: '1494', unit: 'packages' },
      { measure: 'Arrivals are left out.', value: '', unit: '' },
    ]);
  });

  it('#1285 TC1 gives the postings that wait or failed, and those of both that are old', () => {
    expect(postingsRows(translate, { pending: 8, failed: 6, olderThanOneDay: 5 })).toEqual([
      { measure: 'Postings pending / failed', value: '14', unit: 'documents' },
      { measure: 'Postings failed', value: '6', unit: 'documents' },
      { measure: 'Postings older than 24 h', value: '5', unit: 'documents' },
    ]);
  });

  it('#1285 TC1 names a week by its Monday and leaves it empty when nothing was measured', () => {
    const weeks = [
      { weekStartsOn: '2026-12-14', medianMinutes: null, receiptCount: 0 },
      { weekStartsOn: '2026-12-21', medianMinutes: 1890, receiptCount: 4 },
    ];

    expect(weekRows(translate, { ...receivingSample, weeks })).toEqual([
      { measure: '2026-12-14', value: '', unit: 'h' },
      { measure: '2026-12-21', value: '31.5', unit: 'h' },
    ]);
  });

  it('#1285 TC1 #1285 TC3 gives each decision with its reason and age, then the lists that did not load and the notes', () => {
    const lot = {
      key: 'lot',
      name: 'Lot L-1 · Twill',
      why: 'Awaiting decision',
      tone: 'warning',
      address: null,
      age: '31 h',
      wait: { amount: 31, unit: 'hours' },
    } as const;
    const count = { ...lot, name: 'Count SC-2 · A1', why: '3 lines differ', wait: null };
    const posting = {
      ...lot,
      name: 'GRN-9',
      why: 'Failed',
      wait: { amount: 3, unit: 'days' },
    } as const;

    const rows = decisionRows(translate, {
      decisions: [posting, lot, count],
      failedLists: ['Inbound'],
      notes: ['Oldest first.'],
    });

    expect(rows).toEqual([
      { measure: 'GRN-9: Failed', value: '3', unit: 'd' },
      { measure: 'Lot L-1 · Twill: Awaiting decision', value: '31', unit: 'h' },
      { measure: 'Count SC-2 · A1: 3 lines differ', value: '', unit: '' },
      { measure: 'Inbound', value: 'Did not load', unit: '' },
      { measure: 'Oldest first.', value: '', unit: '' },
    ]);
  });
});
