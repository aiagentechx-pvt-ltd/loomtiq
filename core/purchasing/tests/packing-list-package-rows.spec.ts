import {
  inventoryCommandMessages,
  packingListErrors,
  purchasingCommandErrors,
  purchasingMessages,
} from '@loomtiq/contracts';
import type { MappedRow, RawTable } from '@loomtiq/migration';
import {
  checkPackingListPackageRows,
  packingListPreviewLines,
  packingListYesNoTranslations,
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

const emptyMapping = { fields: {}, attributes: {} };
const fileSpec = { dateFormat: 'YYYY-MM-DD' as const, decimalSeparator: '.' as const };
const booleanTranslations = packingListYesNoTranslations({ yes: 'Yes', no: 'No' });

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

const mappedOf = (rowNumber: number, values: Record<string, string>): MappedRow => ({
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

const tableOf = (mapped: readonly MappedRow[]): RawTable => ({
  headers: [],
  rows: mapped.map((row) => ({ rowNumber: row.rowNumber, cells: [] })),
});

const checkRows = (args: {
  rows: ReturnType<typeof readyRow>[];
  mapped: MappedRow[];
  openLines?: MatchableOpenLine[];
  table?: RawTable;
}) =>
  checkPackingListPackageRows({
    rows: args.rows,
    mapped: args.mapped,
    table: args.table ?? tableOf(args.mapped),
    mapping: emptyMapping,
    fileSpec,
    booleanTranslations,
    openLines: args.openLines ?? [openLine],
    ports: fakePackagePorts,
    units,
  }).rows;

describe('packing list package row checks', () => {
  it('PUR-T10c TC1 refuses unknown type, missing weight unit, length weight, zero weight, gross below net, repeat', () => {
    const mapped = [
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
    ];
    const rows = checkRows({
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
      mapped,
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
    const mapped = [
      mappedOf(1, { packageNumber: 'P1', netWeight: '10', weightUnit: 'BOX' }),
      mappedOf(2, { packageNumber: 'P2', netWeight: '10', weightUnit: 'OLD' }),
      mappedOf(3, { packageNumber: 'P3', netWeight: '1.2345', weightUnit: 'KGM' }),
      mappedOf(4, { packageNumber: 'P4', grossWeight: '10' }),
    ];
    const rows = checkRows({
      rows: [readyRow(1, 'P1'), readyRow(2, 'P2'), readyRow(3, 'P3'), readyRow(4, 'P4')],
      mapped,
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
    const over = checkRows({
      rows: overReady,
      mapped: [mappedOf(1, { quantity: '46' })],
      openLines: overOpen,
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

    const within = checkRows({
      rows: [readyRow(1, 'P1', '45')],
      mapped: [mappedOf(1, { quantity: '45' })],
      openLines: [{ ...openLine, alreadyDeclaredValue: '60' }],
    });
    expect(within[0]?.outcome).toBe('ready');
  });

  it('PUR-T10c TC3 refuses every row of a line that is beyond tolerance together', () => {
    const ready = [readyRow(1, 'P1', '23'), readyRow(2, 'P2', '23')];
    const open = [{ ...openLine, alreadyDeclaredValue: '60' }];
    const rows = checkRows({
      rows: ready,
      mapped: [
        mappedOf(1, { packageNumber: 'P1', quantity: '23' }),
        mappedOf(2, { packageNumber: 'P2', quantity: '23' }),
      ],
      openLines: open,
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

  it('#316 TC3 Yes/No in the edition words translate to true/false; anything else is refused', () => {
    const words = { yes: 'Oui', no: 'Non' };
    const translations = packingListYesNoTranslations(words);
    expect(translations).toEqual({ Oui: 'true', Non: 'false' });

    const flag = {
      code: 'inspected',
      label: 'Inspected',
      valueType: 'boolean' as const,
      unit: null,
      unitDecimals: null,
      required: true,
      allowedValues: null,
    };
    const types = [{ typeKey: 'box', label: 'Box', attributes: [flag] }];
    const ports = {
      packageTypes: () => types,
      checkPackageAttributes: (
        typeKey: string,
        attributes: readonly { code: string; value: string }[],
      ) => {
        const type = types.find((candidate) => candidate.typeKey === typeKey);
        const declared = new Set(attributes.map((attribute) => attribute.code));
        const invalid = attributes
          .filter((attribute) => {
            const definition = type?.attributes.find(
              (candidate) => candidate.code === attribute.code,
            );
            return (
              definition === undefined ||
              definition.valueType !== 'boolean' ||
              (attribute.value !== 'true' && attribute.value !== 'false')
            );
          })
          .map((attribute) => ({ attributeCode: attribute.code, problem: 'invalid' as const }));
        const missing = (type?.attributes ?? [])
          .filter((definition) => definition.required && !declared.has(definition.code))
          .map((definition) => ({
            attributeCode: definition.code,
            problem: 'missing' as const,
          }));
        return [...invalid, ...missing];
      },
    };
    const header = 'Inspected';
    const mapped = [
      mappedOf(1, { packageNumber: 'P1' }),
      mappedOf(2, { packageNumber: 'P2' }),
      mappedOf(3, { packageNumber: 'P3' }),
    ];
    const table: RawTable = {
      headers: [header],
      rows: [
        { rowNumber: 1, cells: [words.yes] },
        { rowNumber: 2, cells: [words.no] },
        { rowNumber: 3, cells: ['Maybe'] },
      ],
    };
    const rows = checkPackingListPackageRows({
      rows: [readyRow(1, 'P1'), readyRow(2, 'P2'), readyRow(3, 'P3')],
      mapped,
      table,
      mapping: { fields: {}, attributes: { inspected: header } },
      fileSpec,
      booleanTranslations: translations,
      openLines: [openLine],
      ports,
      units,
    }).rows;
    expect(rows[0]?.outcome).toBe('ready');
    expect(rows[1]?.outcome).toBe('ready');
    expect(rows[2]?.issues[0]).toMatchObject({
      code: purchasingCommandErrors.packageAttributeInvalid.code,
      field: 'inspected',
      value: 'Maybe',
    });
  });
});
