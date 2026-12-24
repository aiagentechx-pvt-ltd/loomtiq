import { entryDecimalsErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { assertDeclaredPackages } from '../application/declared-package-check';
import { matchPackageRow } from '../application/packing-list-matching';
import type { EnteredUnits, EntryDecimals, UnitRecord } from '../application/ports';
import { orderImportPreviewOf } from '../application/purchase-order-import-preview';
import {
  assertEntryDecimals,
  readEntryUnits,
  type EntryLimitUnit,
} from '../application/quantity-decimals';
import { fakePackagePorts } from './fake-package-ports';

const tx = {} as AppDatabase;
const branchId = '0199b2a0-7c31-7abc-8def-000000000011';
const at = { branchId, scope: { branchIds: [branchId], companyIds: [] } };

const unitOf = (code: string, decimals: number, active = true): UnitRecord => ({
  code,
  standardCode: code,
  decimals,
  active,
});
const unitList = [unitOf('KGM', 6), unitOf('MTR', 6), unitOf('H87', 0), unitOf('OLD', 6, false)];

/** Ports over the unit list; a unit code not answered gets no entry in the limits. */
function portsWith(answers: Readonly<Record<string, EntryDecimals>>) {
  return {
    ...fakePackagePorts,
    lookupUnits: vi.fn(async (_tx: AppDatabase, codes: readonly string[]) => {
      const found = new Map<string, UnitRecord>();
      for (const code of codes) {
        const unit = unitList.find((listed) => listed.code === code.toUpperCase());
        if (unit) {
          found.set(code, unit);
        }
      }
      return found;
    }),
    entryDecimals: vi.fn(
      async (_tx: AppDatabase, _asked: EnteredUnits) => new Map(Object.entries(answers)),
    ),
  };
}

const lineOf = (value: string, unit: string, index = 0) => ({
  field: `lines.${index}.quantity`,
  quantity: { value, unit },
});

describe('the entry limit of a connected branch', () => {
  const connected = () =>
    portsWith({ KGM: { kind: 'limit', decimals: 2 }, MTR: { kind: 'unit_not_mapped' } });

  it('#1292 TC1 refuses more decimals than the limit, naming it', async () => {
    await expect(
      assertEntryDecimals(connected(), tx, { ...at, lines: [lineOf('1.235', 'KGM')] }),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [
        {
          field: 'lines.0.quantity',
          message: expect.stringContaining('(1.235 KGM, at most 2 decimals)'),
        },
      ],
    });
  });

  it('#1292 TC1 passes a quantity within the limit and trailing zeros beyond it', async () => {
    const passing = [lineOf('1.23', 'KGM'), lineOf('1.230', 'KGM', 1)];
    await expect(
      assertEntryDecimals(connected(), tx, { ...at, lines: passing }),
    ).resolves.toBeDefined();
  });

  it('#1292 TC2 names every line in a unit that is not mapped', async () => {
    const lines = [lineOf('1', 'MTR'), lineOf('1', 'KGM', 1), lineOf('2', 'MTR', 2)];
    await expect(assertEntryDecimals(connected(), tx, { ...at, lines })).rejects.toMatchObject({
      refusalCode: entryDecimalsErrors.unitNotMapped.code,
      fields: [
        { field: 'lines.0.quantity', message: expect.stringContaining('(MTR)') },
        { field: 'lines.2.quantity' },
      ],
    });
  });

  it.each(['BOX', 'OLD'])(
    '#1292 TC2 keeps %s unknown, not unmapped, and asks no limit for it',
    async (unit) => {
      const ports = connected();
      const lines = [lineOf('1', unit)];
      await expect(assertEntryDecimals(ports, tx, { ...at, lines })).rejects.toMatchObject({
        refusalCode: purchasingCommandErrors.unitUnknown.code,
      });
      expect(ports.entryDecimals).not.toHaveBeenCalled();
    },
  );

  it('#1292 TC3 follows the unit list in a branch without a connection', async () => {
    const ports = portsWith({ KGM: { kind: 'not_connected' } });
    const units = await assertEntryDecimals(ports, tx, {
      ...at,
      lines: [lineOf('1.23456', 'KGM')],
    });
    expect(units.entryUnits.get('KGM')).toEqual(unitOf('KGM', 6));
  });

  it('#1292 TC7 fails when a unit gets no answer', async () => {
    await expect(readEntryUnits(portsWith({}), tx, { ...at, unitCodes: ['KGM'] })).rejects.toThrow(
      'The entry limit of unit KGM was asked for and not answered.',
    );
  });

  it('#1292 TC9 reads the list and the limits once each, by the codes of the unit list', async () => {
    const ports = connected();
    const { entryUnits } = await readEntryUnits(ports, tx, {
      ...at,
      unitCodes: ['KGM', 'kgm', 'KGM', 'MTR'],
    });
    expect(ports.lookupUnits).toHaveBeenCalledTimes(1);
    expect(ports.entryDecimals).toHaveBeenCalledTimes(1);
    expect(ports.entryDecimals).toHaveBeenCalledWith(tx, { ...at, unitCodes: ['KGM', 'MTR'] });
    expect(entryUnits.get('kgm')?.decimals).toBe(2);
  });
});

describe('declared packages in a connected branch', () => {
  const packageOf = (value: string, weight: string) => ({
    label: 'P-1',
    typeKey: 'carton',
    quantity: { value, unit: 'KGM' },
    netWeight: { value: weight, unit: 'KGM' },
    grossWeight: null,
    attributes: [
      { code: 'actual_length', value: '12.3456', unit: 'MTR', source: 'supplier' as const },
    ],
  });

  async function save(pkg: ReturnType<typeof packageOf>) {
    const ports = portsWith({ KGM: { kind: 'limit', decimals: 2 } });
    const lines = [{ quantity: { value: '1.23', unit: 'KGM' }, units: [pkg] }];
    const lineUnits = await readEntryUnits(ports, tx, { ...at, unitCodes: ['KGM'] });
    await assertDeclaredPackages(ports, tx, { lines, lineUnits });
    return ports;
  }

  it('#1292 TC1 refuses a package quantity beyond the limit', async () => {
    await expect(save(packageOf('1.235', '1'))).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [
        {
          field: 'lines.0.units.0.quantity',
          message: expect.stringContaining('(1.235 KGM, at most 2 decimals)'),
        },
      ],
    });
  });

  it('#1292 TC4 takes a weight and an attribute with the decimals of the unit list', async () => {
    const ports = await save(packageOf('1.23', '1.23456'));
    expect(ports.lookupUnits.mock.calls.map(([, codes]) => codes)).toEqual([['KGM'], ['MTR']]);
    expect(ports.entryDecimals).toHaveBeenCalledTimes(1);
  });
});

describe('import rows in a connected branch', () => {
  const listedUnits = new Map([
    ['KGM', unitOf('KGM', 6)],
    ['MTR', unitOf('MTR', 6)],
  ]);
  const entryUnits = new Map<string, EntryLimitUnit>([
    ['KGM', unitOf('KGM', 2)],
    ['MTR', { ...unitOf('MTR', 6), notMapped: true }],
  ]);

  const matchRow = (unit: string, quantityValue: string) =>
    matchPackageRow({
      row: {
        purchaseOrderNumber: 'PO-1',
        purchaseOrderLineNumber: 1,
        itemCode: 'ITEM-A',
        quantityValue,
        unit,
      },
      openLines: [
        {
          purchaseOrderLineId: 'L1',
          purchaseOrderNumber: 'PO-1',
          lineNumber: 1,
          itemCode: 'ITEM-A',
          orderedUnit: unit,
          openQuantityValue: '100',
          alreadyDeclaredValue: '0',
          unitDecimals: 6,
          orderedUnitKnown: true,
        },
      ],
      units: entryUnits,
      itemsByCode: [{ id: 'i1', code: 'ITEM-A', name: 'A', active: true }],
    }).issues;

  const importRow = (
    unit: string,
    quantity: string,
    arrived: ReadonlyMap<string, { id: string; number: string }> = new Map(),
  ) =>
    orderImportPreviewOf({
      headers: [],
      mapped: [
        {
          rowNumber: 2,
          values: { orderNumber: 'PO-1', orderDate: '2026-12-01', quantity, unit },
          issues: [],
        },
      ],
      suppliers: [],
      items: [],
      units: { listedUnits, entryUnits },
      existingByExternalId: arrived,
    }).rows[0]?.issues;

  it.each([
    ['packing list', matchRow],
    ['order import', importRow],
  ])('#1292 TC5 refuses a %s row beyond the limit or in an unmapped unit', (_file, issuesOf) => {
    expect(issuesOf('KGM', '1.235')).toEqual([
      expect.objectContaining({
        code: purchasingCommandErrors.tooManyDecimals.code,
        message: expect.stringContaining('at most 2 decimals'),
      }),
    ]);
    expect(issuesOf('MTR', '1')).toEqual([
      expect.objectContaining({
        code: entryDecimalsErrors.unitNotMapped.code,
        field: 'unit',
        value: 'MTR',
        message: expect.stringContaining('(MTR)'),
      }),
    ]);
    expect(issuesOf('KGM', '1.23')).toEqual([]);
  });

  it('#1292 TC5 holds an order that already arrived to the unit list alone', () => {
    const arrived = new Map([['PO-1', { id: branchId, number: 'PO-00001' }]]);
    expect(importRow('KGM', '1.235', arrived)).toEqual([]);
    expect(importRow('MTR', '1', arrived)).toEqual([]);
  });
});
