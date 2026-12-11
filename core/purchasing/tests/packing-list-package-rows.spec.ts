import {
  inventoryCommandMessages,
  packingListErrors,
  purchasingCommandErrors,
  purchasingMessages,
} from '@loomtiq/contracts';
import {
  checkPackingListPackageRows,
  packingListPreviewLines,
} from '../application/packing-list-package-rows';
import type { MatchableOpenLine } from '../application/packing-list-matching';
import type { UnitRecord } from '../application/ports';
import { fakePackagePorts } from './fake-package-ports';

const openLine: MatchableOpenLine = {
  purchaseOrderLineId: '0199b2a0-7c31-7abc-8def-000000000001',
  purchaseOrderNumber: 'PO-1',
  lineNumber: 1,
  itemCode: 'ITEM-A',
  orderedUnit: 'MTR',
  openQuantityValue: '100',
  alreadyDeclaredValue: '0',
  unitDecimals: 6,
  orderedUnitKnown: true,
};

const units = new Map<string, UnitRecord>([
  ['MTR', { code: 'MTR', standardCode: 'MTR', decimals: 6, active: true }],
  ['KGM', { code: 'KGM', standardCode: 'KGM', decimals: 3, active: true }],
  ['OLD', { code: 'OLD', standardCode: 'KGM', decimals: 3, active: false }],
]);

const readyRow = (rowNumber: number, packageNumber: string, quantity = '10') => ({
  rowNumber,
  packageNumber,
  purchaseOrderNumber: 'PO-1',
  purchaseOrderLineNumber: 1,
  itemCode: 'ITEM-A',
  purchaseOrderLineId: openLine.purchaseOrderLineId,
  quantity: { value: quantity, unit: 'MTR' },
  unitDecimals: 6,
  outcome: 'ready' as const,
  issues: [],
});

const mappedOf = (
  rowNumber: number,
  values: Record<string, string>,
): { rowNumber: number; values: Record<string, string>; issues: [] } => ({
  rowNumber,
  values: {
    packageNumber: 'P1',
    packageType: 'box',
    quantity: '10',
    unit: 'MTR',
    ...values,
  },
  issues: [],
});

describe('packing list package row checks', () => {
  it('PUR-T10c TC1 refuses unknown type, missing weight unit, length weight, zero weight, gross below net, repeat', () => {
    const rows = checkPackingListPackageRows({
      rows: [
        readyRow(1, 'P1'),
        readyRow(2, 'P2'),
        readyRow(3, 'P3'),
        readyRow(4, 'P4'),
        readyRow(5, 'P5'),
        readyRow(6, 'P6'),
        readyRow(7, 'P7'),
        readyRow(8, 'P7'),
      ],
      mapped: [
        mappedOf(1, { packageType: 'crate' }),
        mappedOf(2, { packageNumber: 'P2', netWeight: '10' }),
        mappedOf(3, { packageNumber: 'P3', netWeight: '10', weightUnit: 'MTR' }),
        mappedOf(4, { packageNumber: 'P4', netWeight: '0', weightUnit: 'KGM' }),
        mappedOf(5, { packageNumber: 'P5', grossWeight: '-1', weightUnit: 'KGM' }),
        mappedOf(6, {
          packageNumber: 'P6',
          netWeight: '12',
          grossWeight: '11',
          weightUnit: 'KGM',
        }),
        mappedOf(7, { packageNumber: 'P7' }),
        mappedOf(8, { packageNumber: 'P7' }),
      ],
      openLines: [openLine],
      ports: fakePackagePorts,
      units,
    });
    expect(rows.map((row) => row.issues[0]?.code)).toEqual([
      purchasingCommandErrors.packageTypeUnknown.code,
      packingListErrors.weightUnitMissing.code,
      purchasingCommandErrors.unitNotAllowed.code,
      'invalid',
      'invalid',
      purchasingCommandErrors.grossBelowNet.code,
      undefined,
      'invalid',
    ]);
    expect(rows[2]?.issues[0]).toMatchObject({ field: 'weightUnit', value: 'MTR' });
    expect(rows[3]?.issues[0]).toMatchObject({
      field: 'netWeight',
      message: inventoryCommandMessages.quantityPositive,
      value: '0',
    });
    expect(rows[4]?.issues[0]).toMatchObject({
      field: 'grossWeight',
      message: inventoryCommandMessages.quantityPositive,
      value: '-1',
    });
    expect(rows[7]?.issues[0]?.message).toBe(purchasingMessages.packageNumberRepeated);
  });

  it('PUR-T10c TC1 refuses unknown, inactive and over-precise weight units and a lone gross without a unit', () => {
    const rows = checkPackingListPackageRows({
      rows: [readyRow(1, 'P1'), readyRow(2, 'P2'), readyRow(3, 'P3'), readyRow(4, 'P4')],
      mapped: [
        mappedOf(1, { packageNumber: 'P1', netWeight: '10', weightUnit: 'BOX' }),
        mappedOf(2, { packageNumber: 'P2', netWeight: '10', weightUnit: 'OLD' }),
        mappedOf(3, { packageNumber: 'P3', netWeight: '1.2345', weightUnit: 'KGM' }),
        mappedOf(4, { packageNumber: 'P4', grossWeight: '10' }),
      ],
      openLines: [openLine],
      ports: fakePackagePorts,
      units,
    });
    expect(rows[0]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.unitUnknown.code,
      field: 'weightUnit',
      value: 'BOX',
    });
    expect(rows[1]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.unitUnknown.code,
      field: 'weightUnit',
      value: 'OLD',
    });
    expect(rows[2]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.tooManyDecimals.code,
      field: 'netWeight',
      value: '1.2345',
    });
    expect(rows[2]?.issues).toHaveLength(1);
    expect(rows[3]?.issues[0]).toMatchObject({
      code: packingListErrors.weightUnitMissing.code,
      field: 'grossWeight',
      value: '10',
    });
  });

  it('PUR-T10c TC3 refuses a line beyond tolerance and leaves a within-tolerance sum ready', () => {
    const overReady = [readyRow(1, 'P1', '46')];
    const overOpen = [{ ...openLine, alreadyDeclaredValue: '60' }];
    const over = checkPackingListPackageRows({
      rows: overReady,
      mapped: [mappedOf(1, { quantity: '46' })],
      openLines: overOpen,
      ports: fakePackagePorts,
      units,
    });
    expect(over[0]?.issues[0]?.code).toBe(purchasingCommandErrors.declaredBeyondTolerance.code);
    expect(over[0]?.issues[0]?.message).toContain('46 MTR with 60 already declared, 100 open');
    expect(over[0]?.issues[0]?.value).toBe('46');
    expect(packingListPreviewLines({ readyRows: overReady, openLines: overOpen })[0]).toEqual(
      expect.objectContaining({
        openQuantity: { value: '100', unit: 'MTR' },
        alreadyDeclared: { value: '60', unit: 'MTR' },
      }),
    );

    const within = checkPackingListPackageRows({
      rows: [readyRow(1, 'P1', '45')],
      mapped: [mappedOf(1, { quantity: '45' })],
      openLines: [{ ...openLine, alreadyDeclaredValue: '60' }],
      ports: fakePackagePorts,
      units,
    });
    expect(within[0]?.outcome).toBe('ready');
  });

  it('PUR-T10c TC3 refuses every row of a line that is beyond tolerance together', () => {
    const ready = [readyRow(1, 'P1', '23'), readyRow(2, 'P2', '23')];
    const open = [{ ...openLine, alreadyDeclaredValue: '60' }];
    const rows = checkPackingListPackageRows({
      rows: ready,
      mapped: [
        mappedOf(1, { packageNumber: 'P1', quantity: '23' }),
        mappedOf(2, { packageNumber: 'P2', quantity: '23' }),
      ],
      openLines: open,
      ports: fakePackagePorts,
      units,
    });
    expect(rows.map((row) => row.issues[0]?.code)).toEqual([
      purchasingCommandErrors.declaredBeyondTolerance.code,
      purchasingCommandErrors.declaredBeyondTolerance.code,
    ]);
    expect(rows.map((row) => row.issues[0]?.value)).toEqual(['23', '23']);
    expect(packingListPreviewLines({ readyRows: ready, openLines: open })[0]).toEqual(
      expect.objectContaining({
        openQuantity: { value: '100', unit: 'MTR' },
        alreadyDeclared: { value: '60', unit: 'MTR' },
        packageCount: 2,
      }),
    );
  });
});
