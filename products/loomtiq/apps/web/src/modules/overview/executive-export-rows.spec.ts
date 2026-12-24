import type { ReceivingMeasures } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import {
  dockToStockRows,
  firstPassRows,
  recordAccuracyRows,
  sameDayRows,
  stockByStateRows,
  stockOnHoldRows,
} from './executive-export-rows';
import { receivingSample } from './receiving-sample';

describe('executive export rows', () => {
  it('#1285 TC1 gives the dock-to-stock hours of both periods, and the receipts that wait', () => {
    expect(dockToStockRows(translate, receivingSample)).toEqual([
      { measure: 'Dock-to-stock (median)', value: '31.5', unit: 'h', previous: '27.3' },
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

  it('#1285 TC1 gives a state held in two units two rows', () => {
    const available = {
      stateKey: 'available',
      label: 'Available',
      quantities: [
        { value: '1.25', unit: 'MTR' },
        { value: '1200', unit: 'PCS' },
      ],
    } satisfies Parameters<typeof stockByStateRows>[0][number];

    expect(stockByStateRows([available])).toEqual([
      { measure: 'Available', value: '1.25', unit: 'MTR' },
      { measure: 'Available', value: '1200', unit: 'PCS' },
    ]);
  });
});
