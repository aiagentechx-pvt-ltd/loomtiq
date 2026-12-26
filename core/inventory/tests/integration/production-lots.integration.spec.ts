import { eq } from 'drizzle-orm';
import { trackingErrors, type LifeSpan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { productionReportCommand, setTrackingDimensionsCommand } from '../../index';
import { attributeDefinitionsPackSchema } from '../../domain';
import { attributeValue } from '../../infra/attribute-value-schema';
import { lot, movement, stockKey } from '../../infra/schema';
import { DAY, nar, unitItem, unitPorts, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

const TODAY = '2026-12-20';
const TOMORROW = '2026-12-21';

const producedPorts = {
  ...unitPorts,
  branchToday: async () => TODAY,
  trackingDefinitions: () => ({
    ...unitPorts.trackingDefinitions(),
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_a',
          messageKey: 'pack.attr_a',
          appliesTo: ['lot'],
          valueType: 'text',
          sources: ['measured'],
        },
      ],
    }).attributes,
  }),
};

const DATED_LOT = { code: 'B-1', manufactureDate: '2026-12-20', expiryDate: '2028-12-20' };

async function lotItem(shelfLife: LifeSpan | null = null) {
  const itemId = await seedItem({ unit: 'NAR' });
  await setShelfLife(itemId, shelfLife);
  return itemId;
}

async function setShelfLife(itemId: string, shelfLife: LifeSpan | null) {
  const policy = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false, shelfLife };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
}

function producedLine(itemId: string, toLocationId: string, stated: object = {}) {
  return {
    itemId,
    variantId: null,
    quantity: nar('10'),
    toLocationId,
    status: 'available',
    ...stated,
  };
}

function produce(produced: unknown[]) {
  return runCommand(productionReportCommand({ branchId: branchId(), ports: producedPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: { type: 'job', id: null, code: 'JOB-0001' },
    consumed: [],
    produced,
  });
}

/** Posts the one line and reads the stock key it made. */
async function producedKey(line: ReturnType<typeof producedLine>) {
  const { data: posted } = await produce([line]);
  const [row] = await asUser(database, clerk(), (tx) =>
    tx
      .select()
      .from(stockKey)
      .where(eq(stockKey.id, posted.produced[0]?.toStockKeyId ?? '')),
  );
  if (row === undefined) {
    throw new Error('The report stored no stock key.');
  }
  return row;
}

function storedLots() {
  return asUser(database, clerk(), (tx) => tx.select().from(lot));
}

const FIELDS_OF_ONE_LOT_INSERT = ['code', 'item_id', 'write_outcome'];

async function auditedFieldNamesOf(lotId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entityId, lotId)),
  );
  return rows.map((row) => row.fieldName).sort();
}

describe('production output into lots', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1424 TC1 puts a produced line into its lot with its dates and attributes, and audits the lot once', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');
    const attributes = [{ code: 'attr_a', value: 'red', source: 'measured' }];

    const key = await producedKey(
      producedLine(itemId, placeId, { lot: { ...DATED_LOT, attributes } }),
    );

    const [made, ...others] = await storedLots();
    expect(others).toEqual([]);
    expect(made).toMatchObject({ ...DATED_LOT, itemId, id: key.lotId });
    expect(await balanceOf(key.id)).toBe('10.000000');
    const values = await asUser(database, clerk(), (tx) => tx.select().from(attributeValue));
    expect(values).toMatchObject([{ lotId: key.lotId, attributeCode: 'attr_a', valueText: 'red' }]);
    expect(await auditedFieldNamesOf(key.lotId ?? '')).toEqual(FIELDS_OF_ONE_LOT_INSERT);
  });

  it('#1424 TC1 a second report that states no date joins the lot and makes nothing new', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');
    const first = await producedKey(producedLine(itemId, placeId, { lot: DATED_LOT }));

    const second = await producedKey(producedLine(itemId, placeId, { lot: { code: 'B-1' } }));

    expect(second.id).toBe(first.id);
    expect(await balanceOf(first.id)).toBe('20.000000');
    expect(await storedLots()).toHaveLength(1);
    expect(await auditedFieldNamesOf(first.lotId ?? '')).toEqual(FIELDS_OF_ONE_LOT_INSERT);
  });

  it('#1424 TC2 refuses a lot-tracked item with no lot at the produced line and stores nothing', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');

    await expect(produce([producedLine(itemId, placeId)])).rejects.toMatchObject({
      refusalCode: trackingErrors.lotRequired.code,
      fields: [{ field: 'produced.0.lot' }],
    });
    expect(await countRows(movement)).toBe(0);
  });

  it('#1424 TC3 refuses a lot on an item not tracked by lot and stores nothing', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const placeId = await seedLocation('storage');

    await expect(
      produce([producedLine(itemId, placeId, { lot: DATED_LOT })]),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotNotTracked.code,
      fields: [{ field: 'produced.0.lot' }],
    });
    expect(await storedLots()).toEqual([]);
    expect(await countRows(movement)).toBe(0);
  });

  it('#1424 TC4 refuses an expiry date other than the stored lot has, at the second line that states it', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');
    await produce([producedLine(itemId, placeId, { lot: DATED_LOT })]);
    const before = await countRows(movement);

    await expect(
      produce([
        producedLine(itemId, placeId, { lot: DATED_LOT }),
        producedLine(itemId, placeId, { lot: { ...DATED_LOT, expiryDate: '2028-12-21' } }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotMismatch.code,
      fields: [{ field: 'produced.1.lot.expiryDate' }],
    });
    expect(await countRows(movement)).toBe(before);
    expect(await storedLots()).toMatchObject([DATED_LOT]);
  });

  it.each([
    ['TC5 stores awaiting_qc for held output that states no reason', undefined, 'awaiting_qc'],
    ['TC6 keeps the stated reason of held output', 'retest', 'retest'],
  ])('#1424 %s', async (_name, statusReason, storedReason) => {
    const itemId = await lotItem();
    const placeId = await seedLocation('quality');

    const key = await producedKey(
      producedLine(itemId, placeId, { lot: DATED_LOT, status: 'quality_hold', statusReason }),
    );

    expect(key).toMatchObject({ status: 'quality_hold', statusReason: storedReason });
  });

  it('#1424 TC5 stores no reason for available output', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');

    const key = await producedKey(producedLine(itemId, placeId, { lot: DATED_LOT }));

    expect(key).toMatchObject({ status: 'available', statusReason: null });
  });

  it('#1424 TC7 puts output with a unit and a lot into both', async () => {
    const itemId = await unitItem(true);
    const placeId = await seedLocation('storage');
    const handlingUnit = { code: 'C1', typeKey: 'type_box', parent: null, attributes: [] };

    const key = await producedKey(producedLine(itemId, placeId, { lot: DATED_LOT, handlingUnit }));

    const [made] = await storedLots();
    const unit = await storedUnit('C1');
    expect(key).toMatchObject({ lotId: made?.id, handlingUnitId: unit.id });
  });

  it('#1545 TC8 counts the shelf life from the manufacture date of a produced lot', async () => {
    const itemId = await lotItem({ amount: 24, unit: 'month' });
    const placeId = await seedLocation('storage');

    await produce([
      producedLine(itemId, placeId, { lot: { code: 'B-1', manufactureDate: '2026-12-20' } }),
    ]);

    expect(await storedLots()).toMatchObject([
      { code: 'B-1', expiryDate: '2028-12-20', expirySource: 'from_manufacture' },
    ]);
  });

  it('#1729 TC4 refuses a new lot of an item with a shelf life that states neither date', async () => {
    const itemId = await lotItem({ amount: 24, unit: 'month' });
    const placeId = await seedLocation('storage');

    await expect(
      produce([
        producedLine(itemId, placeId, { lot: { code: 'B-1', manufactureDate: '2026-12-20' } }),
        producedLine(itemId, placeId, { lot: { code: 'B-2' } }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.expiryRequired.code,
      fields: [{ field: 'produced.1.lot.expiryDate', message: expect.stringContaining('B-2') }],
    });
    expect(await storedLots()).toEqual([]);
    expect(await countRows(movement)).toBe(0);
  });

  it('#1903 TC1 refuses a new lot made after today at the branch', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');

    await expect(
      produce([
        producedLine(itemId, placeId, { lot: DATED_LOT }),
        producedLine(itemId, placeId, { lot: { code: 'B-2', manufactureDate: TOMORROW } }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.manufactureDateAfterToday.code,
      fields: [
        {
          field: 'produced.1.lot.manufactureDate',
          message: expect.stringContaining(`(B-2, ${TOMORROW})`),
        },
      ],
    });
    expect(await storedLots()).toEqual([]);
    expect(await countRows(movement)).toBe(0);
  });

  it('#1729 TC4 makes an undated lot of an item without a shelf life', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');

    await produce([producedLine(itemId, placeId, { lot: { code: 'B-1' } })]);

    expect(await storedLots()).toMatchObject([
      { code: 'B-1', expiryDate: null, expirySource: null },
    ]);
  });

  it('#1729 TC4 puts more output into an undated lot made before its item had a shelf life', async () => {
    const itemId = await lotItem();
    const placeId = await seedLocation('storage');
    await produce([producedLine(itemId, placeId, { lot: { code: 'B-1' } })]);
    await setShelfLife(itemId, { amount: 24, unit: 'month' });

    const key = await producedKey(producedLine(itemId, placeId, { lot: { code: 'B-1' } }));

    expect(await balanceOf(key.id)).toBe('20.000000');
  });
});
