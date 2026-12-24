import { eq } from 'drizzle-orm';
import { documentNumberErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmPurchaseOrderCommand,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
} from '../../index';
import { expectedReceiptUnit } from '../../infra/declared-package-schema';
import { findDeclaredPackages } from '../../infra/declared-package-repository';
import { expectedReceipt, purchaseOrderLine } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
} from './command-fixture';
import {
  insertDeclaredPackage,
  insertExpectedLine,
  insertExpectedReceipt,
} from './purchasing-fixtures';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');

const packageOf = (
  label: string,
  value: string,
  overrides: {
    typeKey?: string;
    attributes?: { code: string; value: string; unit?: string; source: 'supplier' }[];
  } = {},
) => ({
  label,
  typeKey: overrides.typeKey ?? 'box',
  quantity: { value, unit: 'H87' },
  lotCode: 'LOT-A',
  netWeight: { value: '10', unit: 'KGM' },
  grossWeight: { value: '11', unit: 'KGM' },
  attributes: overrides.attributes ?? [],
});

const rollLength = {
  code: 'actual_length',
  value: '12.5',
  unit: 'MTR',
  source: 'supplier' as const,
};
const rollDyedOn = { code: 'dyed_on', value: '2026-12-01', source: 'supplier' as const };
const rollAttributes = [rollLength, rollDyedOn];

async function confirmedLine(): Promise<string> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody({ supplierId, itemId }, { lines: [orderLineOf(itemId, '100', 'H87')] }),
  );
  await executeCommand(caller, confirmPurchaseOrderCommand(options), {
    commandId: uuidv7(),
    purchaseOrderId: saved.data.purchaseOrderId,
    expectedVersion: 1,
  });
  const lines = await readAs(at.user, (tx) =>
    tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, saved.data.purchaseOrderId)),
  );
  const lineId = lines[0]?.id;
  if (!lineId) {
    throw new Error('confirmed order has no line');
  }
  return lineId;
}

function receiptBody(lineId: string, value: string, units: object[]) {
  return {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId,
    expectedArrivalDate: '2026-12-05',
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: [
      {
        purchaseOrderLineId: lineId,
        quantity: { value, unit: 'H87' },
        supplierLotCode: null,
        units,
      },
    ],
  };
}

async function saveReceipt(lineId: string, value: string, units: object[]) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    receiptBody(lineId, value, units),
  );
}

/** Stores a package of another expected receipt that already has this code. */
async function holdPackageCode(purchaseOrderLineId: string, packageCode: string): Promise<void> {
  const at = home();
  const writer = { tenant: at.tenant, branchId: at.branch.id };
  await readAs(at.user, async (tx) => {
    const expectedReceiptId = await insertExpectedReceipt(tx, writer);
    const expectedReceiptLineId = await insertExpectedLine(tx, writer, {
      expectedReceiptId,
      purchaseOrderLineId,
    });
    await insertDeclaredPackage(tx, writer, {
      expectedReceiptId,
      expectedReceiptLineId,
      packageCode,
    });
  });
}

function storedCounts(): Promise<{ receipts: number; packages: number }> {
  return readAs(home().user, async (tx) => ({
    receipts: (await tx.select().from(expectedReceipt)).length,
    packages: (await tx.select().from(expectedReceiptUnit)).length,
  }));
}

describe('saving an expected receipt keeps its declared packages', () => {
  let lineId: string;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    lineId = await confirmedLine();
  });

  it('PUR-T08g TC1 stores three packages of 4 H87 with lot, type, weights and codes', async () => {
    const saved = await saveReceipt(lineId, '12', [
      packageOf('R-1', '4'),
      packageOf('R-2', '4'),
      packageOf('R-3', '4'),
    ]);
    const stored = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [saved.data.expectedReceiptId]),
    );
    expect(
      stored.packages
        .map((row) => [
          row.label,
          row.typeKey,
          row.lotCode,
          row.quantityValue,
          row.netWeightValue,
          row.packageCode,
        ])
        .sort(),
    ).toEqual([
      ['R-1', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000001'],
      ['R-2', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000002'],
      ['R-3', 'box', 'LOT-A', '4.000000', '10.000000', 'PKG-000003'],
    ]);
  });

  it('PUR-T08g TC7 saves a line with no packages as before', async () => {
    const saved = await saveReceipt(lineId, '12', []);
    const stored = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [saved.data.expectedReceiptId]),
    );
    expect(stored.packages).toEqual([]);
  });

  it('PUR-T08g TC8 stores packages once when the save is replayed', async () => {
    const body = receiptBody(lineId, '12', [
      packageOf('R-1', '4'),
      packageOf('R-2', '4'),
      packageOf('R-3', '4'),
    ]);
    const at = home();
    const command = saveExpectedReceiptCommand(optionsFor(at, directory));
    const first = await executeCommand(await callerWith(at.user), command, body);
    expect(await executeCommand(await callerWith(at.user), command, body)).toEqual(first);
    const stored = await readAs(at.user, (tx) =>
      findDeclaredPackages(tx, [first.data.expectedReceiptId]),
    );
    expect(stored.packages).toHaveLength(3);
  });

  it('#297 TC3 refuses a non-mass weight and keeps no receipt and no packages', async () => {
    const at = home();
    const before = await leftBehind(at.user);
    const countsBefore = await readAs(at.user, async (tx) => ({
      receipts: (await tx.select().from(expectedReceipt)).length,
      packages: (await tx.select().from(expectedReceiptUnit)).length,
    }));
    await expect(
      saveReceipt(lineId, '4', [
        {
          ...packageOf('R-1', '4'),
          netWeight: { value: '10', unit: 'MTR' },
          grossWeight: { value: '11', unit: 'MTR' },
        },
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.unitNotAllowed.code,
      fields: [{ field: 'lines.0.units.0.netWeight' }],
    });
    expect(await leftBehind(at.user)).toEqual(before);
    expect(
      await readAs(at.user, async (tx) => ({
        receipts: (await tx.select().from(expectedReceipt)).length,
        packages: (await tx.select().from(expectedReceiptUnit)).length,
      })),
    ).toEqual(countsBefore);
  });

  it.each([
    { units: ['R-1'], named: 'declared_package PKG-000001' },
    { units: ['R-1', 'R-2', 'R-3'], named: 'declared_package PKG-000001 to PKG-000003' },
  ])(
    '#1118 TC2 refuses an expected receipt when a package code of $units is taken, and stores nothing',
    async ({ units, named }) => {
      await holdPackageCode(lineId, 'PKG-000001');
      const before = await leftBehind(home().user);
      const countsBefore = await storedCounts();

      await expect(
        saveReceipt(
          lineId,
          String(units.length * 4),
          units.map((label) => packageOf(label, '4')),
        ),
      ).rejects.toMatchObject({
        refusalCode: documentNumberErrors.numberTaken.code,
        fields: [{ field: 'number', message: expect.stringContaining(`(${named})`) }],
      });

      expect(await storedCounts()).toEqual(countsBefore);
      expect(await leftBehind(home().user)).toEqual(before);
    },
  );

  it('#36 TC1 stores a roll length and dye date as typed supplier attributes', async () => {
    const saved = await saveReceipt(lineId, '4', [
      packageOf('R-1', '4', { typeKey: 'roll', attributes: rollAttributes }),
    ]);
    const stored = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [saved.data.expectedReceiptId]),
    );
    expect(
      stored.attributes
        .map((row) => [
          row.attributeCode,
          row.valueDecimal,
          row.valueUnit,
          row.valueDate,
          row.source,
        ])
        .sort(),
    ).toEqual([
      ['actual_length', '12.500000', 'MTR', null, 'supplier'],
      ['dyed_on', null, null, '2026-12-01', 'supplier'],
    ]);
  });

  it('#36 TC2–TC4 refuse bad attributes and store nothing', async () => {
    const at = home();
    const before = await leftBehind(at.user);
    const countsBefore = await readAs(at.user, async (tx) => ({
      receipts: (await tx.select().from(expectedReceipt)).length,
      packages: (await tx.select().from(expectedReceiptUnit)).length,
    }));
    const invalid = purchasingCommandErrors.packageAttributeInvalid.code;
    const missing = purchasingCommandErrors.packageAttributeMissing.code;
    const refusals: Array<[object[], string, RegExp | string]> = [
      [
        [
          packageOf('R-1', '4', {
            attributes: [{ code: 'shade', value: 'A', source: 'supplier' }],
          }),
        ],
        invalid,
        /R-1.*shade/,
      ],
      [
        [
          packageOf('R-1', '4', {
            attributes: [{ code: 'actual_length', value: '12', unit: 'MTR', source: 'supplier' }],
          }),
        ],
        invalid,
        /R-1.*actual_length/,
      ],
      [
        [
          packageOf('R-1', '4', {
            typeKey: 'roll',
            attributes: [{ ...rollLength, value: '12,5' }, rollDyedOn],
          }),
        ],
        invalid,
        '12,5',
      ],
      [
        [
          packageOf('R-1', '4', {
            typeKey: 'roll',
            attributes: [rollLength, { ...rollDyedOn, value: '31/12/2026' }],
          }),
        ],
        invalid,
        '31/12/2026',
      ],
      [
        [
          packageOf('R-1', '4', {
            typeKey: 'roll',
            attributes: [{ ...rollLength, value: '1.1234567' }, rollDyedOn],
          }),
        ],
        invalid,
        '1.1234567',
      ],
      [[packageOf('R-1', '4', { typeKey: 'roll' })], missing, /R-1.*actual_length/],
    ];
    for (const [units, code, detail] of refusals) {
      await expect(saveReceipt(lineId, '4', units)).rejects.toMatchObject({
        refusalCode: code,
        fields: [
          {
            field: 'lines.0.units.0.attributes',
            message:
              typeof detail === 'string'
                ? expect.stringContaining(detail)
                : expect.stringMatching(detail),
          },
        ],
      });
    }
    expect(await leftBehind(at.user)).toEqual(before);
    expect(
      await readAs(at.user, async (tx) => ({
        receipts: (await tx.select().from(expectedReceipt)).length,
        packages: (await tx.select().from(expectedReceiptUnit)).length,
      })),
    ).toEqual(countsBefore);
  });
});
