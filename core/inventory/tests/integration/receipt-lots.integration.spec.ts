import { and, count, eq } from 'drizzle-orm';
import { trackingErrors, inventoryCommandErrors, type LifeSpan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import {
  openingBalanceCommand,
  putAwayCommand,
  receiveStockCommand,
  scrapCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { attributeValue } from '../../infra/attribute-value-schema';
import {
  location,
  lot,
  movement,
  movementLine,
  stockKey,
  trackingPolicy,
} from '../../infra/schema';
import {
  attributeDefinitionsPackSchema,
  handlingUnitTypesPackSchema,
  type AttributeDefinition,
} from '../../domain';
import {
  FIXTURE_TODAY,
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-02';
const QUANTITY = { value: '10', unit: 'NAR' };
const STORED_EXPIRY = '2027-01-31';
const OTHER_EXPIRY = '2027-02-28';

function packAttribute(code: string, fields: Record<string, unknown> = {}) {
  return {
    code,
    messageKey: `pack.${code}`,
    appliesTo: ['lot'],
    valueType: 'text',
    sources: ['supplier'],
    ...fields,
  };
}

const baseAttributes = attributeDefinitionsPackSchema.parse({
  attributes: [
    packAttribute('attr_a'),
    packAttribute('attr_b'),
    packAttribute('attr_c', { valueType: 'decimal', unitCode: 'KGM' }),
  ],
}).attributes;

const requiredAttributes = attributeDefinitionsPackSchema.parse({
  attributes: [packAttribute('attr_a', { requiredAtReceipt: true })],
}).attributes;

const handlingUnitTypes = handlingUnitTypesPackSchema.parse({
  types: [{ key: 'type_box', messageKey: 'pack.type.box', maxContentKeys: 1 }],
}).types;

const twoValues = [
  { code: 'attr_a', value: 'red', source: 'supplier' },
  { code: 'attr_b', value: 'blue', source: 'supplier' },
];

function portsFor(attributes: readonly AttributeDefinition[]) {
  return {
    ...ports,
    trackingDefinitions: () => ({ attributes: [...attributes], handlingUnitTypes }),
  };
}

function receiptBody(lines: unknown[], commandId = uuidv7()) {
  return { commandId, businessDate: BUSINESS_DATE, sourceDocument: null, lines };
}

function lineOf(itemId: string, toLocationId: string, lotInput?: Record<string, unknown>) {
  return {
    itemId,
    variantId: null,
    quantity: QUANTITY,
    toLocationId,
    ...(lotInput === undefined ? {} : { lot: lotInput }),
  };
}

function receive(body: unknown, attributes: readonly AttributeDefinition[] = baseAttributes) {
  return runCommand(
    receiveStockCommand({ branchId: branchId(), ports: portsFor(attributes) }),
    body,
  );
}

async function trackItem(
  itemId: string,
  policy: { expiryRequired?: boolean; shelfLife?: LifeSpan } = {},
) {
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
    ...policy,
  });
}

async function countTable(table: typeof lot | typeof attributeValue): Promise<number> {
  const [row] = await asUser(database, clerk(), (tx) => tx.select({ total: count() }).from(table));
  if (row === undefined) {
    throw new Error('The count query returned no row.');
  }
  return row.total;
}

async function expectNothingStored() {
  expect(await countRows(movement)).toBe(0);
  expect(await countRows(stockKey)).toBe(0);
  expect(await countTable(lot)).toBe(0);
  expect(await countTable(attributeValue)).toBe(0);
}

async function requireLot(code: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(lot).where(eq(lot.code, code)),
  );
  if (rows.length !== 1) {
    throw new Error(`Expected one lot ${code}, found ${rows.length}.`);
  }
  const stored = rows[0];
  if (stored === undefined) {
    throw new Error(`Lot ${code} was not stored.`);
  }
  return stored;
}

async function requireKey(stockKeyId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(stockKey).where(eq(stockKey.id, stockKeyId)),
  );
  if (row === undefined) {
    throw new Error(`Stock key ${stockKeyId} was not stored.`);
  }
  return row;
}

function requireToKey(lines: readonly { toStockKeyId: string }[], label: string): string {
  const stockKeyId = lines[0]?.toStockKeyId;
  if (stockKeyId === undefined) {
    throw new Error(`${label} stored no stock key.`);
  }
  return stockKeyId;
}

async function lotAuditFields(lotId: string): Promise<string[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName })
      .from(auditEntryProbe)
      .where(
        and(
          eq(auditEntryProbe.entity, 'lot'),
          eq(auditEntryProbe.entityId, lotId),
          eq(auditEntryProbe.action, 'insert'),
        ),
      ),
  );
  return rows.map((row) => row.fieldName).sort();
}

const attributeCases = [
  {
    label: 'an undefined attribute',
    attributes: [{ code: 'attr_z', value: 'x', source: 'supplier' }],
    definitions: baseAttributes,
    code: trackingErrors.attributeNotDefined.code,
    field: 'lines.0.lot.attributes.0',
    detail: 'attr_z',
  },
  {
    label: 'a disallowed source',
    attributes: [{ code: 'attr_a', value: 'x', source: 'measured' }],
    definitions: baseAttributes,
    code: trackingErrors.attributeSourceNotAllowed.code,
    field: 'lines.0.lot.attributes.0',
    detail: 'measured',
  },
  {
    label: 'a wrong value',
    attributes: [{ code: 'attr_a', value: '', source: 'supplier' }],
    definitions: baseAttributes,
    code: trackingErrors.attributeValueInvalid.code,
    field: 'lines.0.lot.attributes.0',
    detail: '()',
  },
  {
    label: 'an over-long decimal',
    attributes: [{ code: 'attr_c', value: '100000000000000', unit: 'KGM', source: 'supplier' }],
    definitions: baseAttributes,
    code: trackingErrors.attributeValueInvalid.code,
    field: 'lines.0.lot.attributes.0',
    detail: '100000000000000',
  },
  {
    label: 'a required attribute missing',
    attributes: [],
    definitions: requiredAttributes,
    code: trackingErrors.attributeRequired.code,
    field: 'lines.0.lot.attributes',
    detail: 'attr_a',
  },
];

describe('receipt and opening balance with lots', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T09 TC1 stores one lot and reuses it and its key on the next receipt', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const bin = await seedLocation('storage');
    const body = receiptBody([lineOf(itemId, bin, { code: 'L1', attributes: twoValues })]);
    const { data: first } = await receive(body);
    const toKeyId = requireToKey(first.lines, 'Receipt');
    const stored = await requireLot('L1');
    expect(await requireKey(toKeyId)).toMatchObject({ lotId: stored.id, itemId });
    expect(await countTable(lot)).toBe(1);
    expect(await countTable(attributeValue)).toBe(2);
    const audited = await lotAuditFields(stored.id);
    expect(audited).toEqual(expect.arrayContaining(['code', 'item_id']));
    expect(audited.filter((fieldName) => fieldName === 'code')).toHaveLength(1);

    const again = receiptBody([lineOf(itemId, bin, { code: 'L1', attributes: twoValues })]);
    const { data: second } = await receive(again);
    expect(requireToKey(second.lines, 'Second receipt')).toBe(toKeyId);
    expect(await countTable(lot)).toBe(1);
    expect(await countRows(stockKey)).toBe(2);
    expect(await countTable(attributeValue)).toBe(4);
    expect(await lotAuditFields(stored.id)).toEqual(audited);
    expect(await balanceOf(toKeyId)).toBe('20.000000');
    const values = await asUser(database, clerk(), (tx) =>
      tx.select().from(attributeValue).where(eq(attributeValue.lotId, stored.id)),
    );
    expect(values.map((row) => row.reasonCode)).toEqual([null, null, null, null]);
    expect(values.map((row) => row.valueText).sort()).toEqual(['blue', 'blue', 'red', 'red']);
  });

  it('INV-M2-T09 TC2 refuses a missing lot and a lot on an untracked item', async () => {
    const trackedId = await seedItem({ unit: 'NAR' });
    await trackItem(trackedId);
    const bin = await seedLocation('storage');
    await expect(receive(receiptBody([lineOf(trackedId, bin)]))).rejects.toMatchObject({
      refusalCode: trackingErrors.lotRequired.code,
      fields: [{ field: 'lines.0.lot' }],
    });
    const plainId = await seedItem({ unit: 'NAR' });
    await expect(
      receive(receiptBody([lineOf(plainId, bin, { code: 'L1' })])),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotNotTracked.code,
      fields: [{ field: 'lines.0.lot' }],
    });
    await expectNothingStored();
  });

  it('INV-M2-T09 TC3 refuses a lot that omits a required expiry date', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId, { expiryRequired: true });
    const bin = await seedLocation('storage');
    await expect(receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]))).rejects.toMatchObject(
      {
        refusalCode: trackingErrors.expiryRequired.code,
        fields: [{ field: 'lines.0.lot.expiryDate' }],
      },
    );
    await expectNothingStored();
  });

  it.each(attributeCases)(
    'INV-M2-T09 TC4 refuses $label',
    async ({ attributes, definitions, code, field, detail }) => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');
      await expect(
        receive(receiptBody([lineOf(itemId, bin, { code: 'L1', attributes })]), definitions),
      ).rejects.toMatchObject({
        refusalCode: code,
        fields: [{ field, message: expect.stringContaining(detail) }],
      });
      await expectNothingStored();
    },
  );

  it('INV-M2-T09 TC5 refuses a stated expiry that differs from the stored lot', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const bin = await seedLocation('storage');
    await receive(receiptBody([lineOf(itemId, bin, { code: 'L1', expiryDate: STORED_EXPIRY })]));
    await expect(
      receive(
        receiptBody([
          lineOf(itemId, bin, {
            code: 'L1',
            expiryDate: OTHER_EXPIRY,
            attributes: twoValues,
          }),
        ]),
      ),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotMismatch.code,
      fields: [{ field: 'lines.0.lot.expiryDate', message: expect.stringContaining(OTHER_EXPIRY) }],
    });
    expect((await requireLot('L1')).expiryDate).toBe(STORED_EXPIRY);
    expect(await countTable(attributeValue)).toBe(0);
    expect(await countRows(movement)).toBe(1);

    await expect(
      receive(
        receiptBody([
          lineOf(itemId, bin, { code: 'L2', expiryDate: '2027-03-31' }),
          lineOf(itemId, bin, { code: 'L2', expiryDate: '2027-04-30' }),
        ]),
      ),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.lotMismatch.code,
      fields: [{ field: 'lines.1.lot.expiryDate' }],
    });
    const codes = await asUser(database, clerk(), (tx) => tx.select({ code: lot.code }).from(lot));
    expect(codes.map((row) => row.code)).toEqual(['L1']);
  });

  it('INV-M2-T09 TC6 refuses an origin party until a party check exists', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const bin = await seedLocation('storage');
    const originPartyId = uuidv7();
    await expect(
      receive(receiptBody([lineOf(itemId, bin, { code: 'L1', originPartyId })])),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.notSupportedYet.code,
      fields: [
        {
          field: 'lines.0.lot.originPartyId',
          message: expect.stringContaining(originPartyId),
        },
      ],
    });
    await expectNothingStored();
  });

  it('INV-M2-T09 TC7 posts an opening balance with a lot the way a receipt does', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const rack = await seedLocation('storage');
    const { data: posted } = await runCommand(
      openingBalanceCommand({ branchId: branchId(), ports: portsFor(baseAttributes) }),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        lines: [lineOf(itemId, rack, { code: 'L1', attributes: twoValues })],
      },
    );
    const toKeyId = requireToKey(posted.lines, 'Opening balance');
    const stored = await requireLot('L1');
    expect(await requireKey(toKeyId)).toMatchObject({ lotId: stored.id });
    expect(await countTable(attributeValue)).toBe(2);
    const [postedMovement] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, posted.movementId)),
    );
    if (postedMovement === undefined) {
      throw new Error('Opening balance stored no movement.');
    }
    expect(postedMovement.movementType).toBe('opening_balance');
    const [line] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.movementId, posted.movementId)),
    );
    if (line === undefined) {
      throw new Error('Opening balance stored no line.');
    }
    const fromKey = await requireKey(line.fromStockKeyId);
    expect(fromKey.lotId).toBe(stored.id);
    const [place] = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.id, fromKey.locationId)),
    );
    if (place === undefined) {
      throw new Error('Opening balance stored no opening location.');
    }
    expect(place.locationType).toBe('opening');
  });

  it('INV-M2-T09 TC8 keeps the lot when the key is put away and scrapped', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const receiving = await seedLocation('receiving');
    const rack = await seedLocation('storage');
    const { data: received } = await receive(
      receiptBody([lineOf(itemId, receiving, { code: 'L1', attributes: twoValues })]),
    );
    const receivingKeyId = requireToKey(received.lines, 'Receipt');
    const { data: placed } = await runCommand(
      putAwayCommand({ branchId: branchId(), ports: portsFor(baseAttributes) }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-04',
        lines: [{ stockKeyId: receivingKeyId, quantity: QUANTITY, toLocationId: rack }],
      },
    );
    const storedKeyId = requireToKey(placed.lines, 'Put away');
    const { data: scrapped } = await runCommand(
      scrapCommand({ branchId: branchId(), ports: portsFor(baseAttributes) }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-05',
        reasonCode: 'write_off',
        lines: [{ stockKeyId: storedKeyId, quantity: QUANTITY }],
      },
    );
    const [scrapLine] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movementLine).where(eq(movementLine.movementId, scrapped.movementId)),
    );
    if (scrapLine === undefined) {
      throw new Error('Scrap stored no line.');
    }
    const lotId = (await requireLot('L1')).id;
    expect((await requireKey(receivingKeyId)).lotId).toBe(lotId);
    expect((await requireKey(storedKeyId)).lotId).toBe(lotId);
    expect((await requireKey(scrapLine.toStockKeyId)).lotId).toBe(lotId);
  });

  it('INV-M2-T09 TC9 refuses turning lot tracking off while lot stock is on hand', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const bin = await seedLocation('storage');
    await receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]));
    await expect(
      runCommand(setTrackingDimensionsCommand, {
        commandId: uuidv7(),
        itemId,
        lotTracked: false,
        expiryRequired: false,
        handlingUnitTracked: false,
      }),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.trackingChangeStrandsStock.code,
      fields: [{ field: 'lotTracked', message: expect.stringContaining(itemId) }],
    });
    const [policy] = await asUser(database, clerk(), (tx) =>
      tx.select().from(trackingPolicy).where(eq(trackingPolicy.itemId, itemId)),
    );
    expect(policy).toMatchObject({ lotTracked: true });
  });

  it('INV-M2-T09 TC11 refuses another branch and replays without a second lot', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await trackItem(itemId);
    const rack = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    await expect(
      receive(receiptBody([lineOf(itemId, elsewhere, { code: 'L1', attributes: twoValues })])),
    ).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
    await expectNothingStored();

    const body = receiptBody([lineOf(itemId, rack, { code: 'L1', attributes: twoValues })]);
    const first = await receive(body);
    const replay = await receive(body);
    expect(replay.data).toEqual(first.data);
    expect(await countTable(lot)).toBe(1);
    expect(await countTable(attributeValue)).toBe(2);
    expect(await countRows(movement)).toBe(1);

    await expect(
      receive(
        receiptBody(
          [
            {
              ...lineOf(itemId, rack, { code: 'L1', attributes: twoValues }),
              quantity: { value: '11', unit: 'NAR' },
            },
          ],
          body.commandId,
        ),
      ),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await countTable(lot)).toBe(1);
    expect(await countTable(attributeValue)).toBe(2);
    expect(await countRows(movement)).toBe(1);
  });

  describe('expiry date of the lot', () => {
    const SIX_MONTHS = { amount: 6, unit: 'month' } as const;

    function openStock(line: ReturnType<typeof lineOf>) {
      return runCommand(openingBalanceCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        lines: [line],
      });
    }

    it('#1545 TC3 counts the shelf life from the receipt date when the lot states no date', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]));

      expect(await requireLot('L1')).toMatchObject({
        expiryDate: '2027-06-02',
        expirySource: 'from_receipt',
      });
    });

    it('#1729 TC1 counts the shelf life from today at the branch when the receipt is dated later', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      // Today at the branch is 3 December 2026 (`FIXTURE_TODAY`).
      await receive({
        ...receiptBody([lineOf(itemId, bin, { code: 'L1' })]),
        businessDate: '2027-03-31',
      });

      expect(await requireLot('L1')).toMatchObject({
        expiryDate: '2027-06-03',
        expirySource: 'from_receipt',
      });
    });

    it('#1729 TC2 counts the shelf life from the date of a receipt dated before today', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      await receive({
        ...receiptBody([lineOf(itemId, bin, { code: 'L1' })]),
        businessDate: '2026-11-15',
      });

      expect(await requireLot('L1')).toMatchObject({
        expiryDate: '2027-05-15',
        expirySource: 'from_receipt',
      });
    });

    it.each([
      { order: 'first', lots: [{ code: 'L1', expiryDate: STORED_EXPIRY }, { code: 'L1' }] },
      { order: 'last', lots: [{ code: 'L1' }, { code: 'L1', expiryDate: STORED_EXPIRY }] },
    ])(
      '#1729 TC3 a new lot gets the expiry date that one of its lines states, stated $order',
      async ({ lots }) => {
        const itemId = await seedItem({ unit: 'NAR' });
        await trackItem(itemId, { shelfLife: SIX_MONTHS });
        const bin = await seedLocation('storage');

        await receive(receiptBody(lots.map((lotInput) => lineOf(itemId, bin, lotInput))));

        expect(await requireLot('L1')).toMatchObject({
          expiryDate: STORED_EXPIRY,
          expirySource: 'stated',
        });
      },
    );

    it('#1729 TC3 refuses a manufacture date after the expiry date another line of the lot states', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');

      await expect(
        receive(
          receiptBody([
            lineOf(itemId, bin, { code: 'L1', manufactureDate: OTHER_EXPIRY }),
            lineOf(itemId, bin, { code: 'L1', expiryDate: STORED_EXPIRY }),
          ]),
        ),
      ).rejects.toMatchObject({
        refusalCode: trackingErrors.lotMismatch.code,
        fields: [{ field: 'lines.1.lot', message: expect.stringContaining('L1') }],
      });
      await expectNothingStored();
    });

    it('#1545 TC4 refuses opening stock with a shelf life and no date', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      await expect(openStock(lineOf(itemId, bin, { code: 'L1' }))).rejects.toMatchObject({
        refusalCode: trackingErrors.expiryRequired.code,
        fields: [{ field: 'lines.0.lot.expiryDate', message: expect.stringContaining('L1') }],
      });
      await expectNothingStored();
    });

    it('#1545 TC4 takes opening stock with a shelf life and a manufacture date', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      await openStock(lineOf(itemId, bin, { code: 'L1', manufactureDate: '2026-10-15' }));
      expect(await requireLot('L1')).toMatchObject({
        expiryDate: '2027-04-15',
        expirySource: 'from_manufacture',
      });
    });

    const DAY_AFTER_TODAY = '2026-12-04';

    it.each([
      {
        name: 'a receipt',
        post: (line: ReturnType<typeof lineOf>) =>
          receive({ ...receiptBody([line]), businessDate: DAY_AFTER_TODAY }),
      },
      { name: 'an opening balance', post: openStock },
    ])('#1903 TC1 refuses $name of a new lot made after today', async ({ post }) => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');

      await expect(
        post(lineOf(itemId, bin, { code: 'L1', manufactureDate: DAY_AFTER_TODAY })),
      ).rejects.toMatchObject({
        refusalCode: trackingErrors.manufactureDateAfterToday.code,
        fields: [
          {
            field: 'lines.0.lot.manufactureDate',
            message: expect.stringContaining(`(L1, ${DAY_AFTER_TODAY})`),
          },
        ],
      });
      await expectNothingStored();
    });

    it('#1903 TC2 receives a new lot made today', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');

      await receive(
        receiptBody([lineOf(itemId, bin, { code: 'L1', manufactureDate: FIXTURE_TODAY })]),
      );

      expect((await requireLot('L1')).manufactureDate).toBe(FIXTURE_TODAY);
    });

    it('#1903 receives more of a lot stored with a later date, whatever today is', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');
      const madeLater = receiptBody([
        lineOf(itemId, bin, { code: 'L1', manufactureDate: DAY_AFTER_TODAY }),
      ]);
      await runCommand(
        receiveStockCommand({
          branchId: branchId(),
          ports: { ...ports, branchToday: async () => DAY_AFTER_TODAY },
        }),
        madeLater,
      );

      await receive({ ...madeLater, commandId: uuidv7() });

      expect(await countRows(movement)).toBe(2);
    });

    it('#1903 TC4 asks for no date when no lot states one', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');
      const branchToday = vi.fn(ports.branchToday);

      await runCommand(
        receiveStockCommand({ branchId: branchId(), ports: { ...ports, branchToday } }),
        receiptBody([lineOf(itemId, bin, { code: 'L1' })]),
      );

      expect(branchToday).not.toHaveBeenCalled();
    });

    it('#1545 TC5 keeps the date of a lot that a later delivery joins', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');
      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1', expiryDate: STORED_EXPIRY })]));

      await receive({
        ...receiptBody([lineOf(itemId, bin, { code: 'L1' })]),
        businessDate: '2026-12-25',
      });

      expect(await requireLot('L1')).toMatchObject({
        expiryDate: STORED_EXPIRY,
        expirySource: 'stated',
      });
    });

    it('#1545 TC5 refuses a later delivery that states another date than its lot has', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');
      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1', expiryDate: STORED_EXPIRY })]));

      await expect(
        receive(receiptBody([lineOf(itemId, bin, { code: 'L1', expiryDate: OTHER_EXPIRY })])),
      ).rejects.toMatchObject({
        refusalCode: trackingErrors.lotMismatch.code,
        fields: [{ field: 'lines.0.lot.expiryDate' }],
      });
      expect((await requireLot('L1')).expiryDate).toBe(STORED_EXPIRY);
    });

    it('#1545 TC6 a shelf life gives the expiry date the policy requires', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { expiryRequired: true, shelfLife: SIX_MONTHS });
      const bin = await seedLocation('storage');

      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]));

      expect((await requireLot('L1')).expiryDate).toBe('2027-06-02');
    });

    it('#1545 TC7 a line joining a lot that has an expiry date need not state it', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId, { expiryRequired: true });
      const bin = await seedLocation('storage');
      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1', expiryDate: STORED_EXPIRY })]));

      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]));

      expect(await countRows(movement)).toBe(2);
      expect((await requireLot('L1')).expiryDate).toBe(STORED_EXPIRY);
    });

    it('#1545 TC7 still refuses a line joining a lot that has no expiry date', async () => {
      const itemId = await seedItem({ unit: 'NAR' });
      await trackItem(itemId);
      const bin = await seedLocation('storage');
      await receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })]));
      await trackItem(itemId, { expiryRequired: true });

      await expect(
        receive(receiptBody([lineOf(itemId, bin, { code: 'L1' })])),
      ).rejects.toMatchObject({ refusalCode: trackingErrors.expiryRequired.code });
    });
  });
});
