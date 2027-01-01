import { and, eq } from 'drizzle-orm';
import { itemMasterMessages, type SetTrackingDimensionsInput } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  auditEntryProbe,
  expectPostgres,
  useTestDatabase,
  type SeededUser,
} from '@loomtiq/testing';
import { executeCommand, stampInsert, type CommandDefinition } from '@loomtiq/write';
import {
  applyItemChange,
  readItemsKeptInUnits,
  readItemsTrackedByLot,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import {
  findLifeRulesForItems,
  findTrackingDimensionsForItems,
} from '../../infra/tracking-policy-repository';
import { trackingPolicy } from '../../infra/schema';
import { writeStamp } from './stock-seed';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const noLifeRules = { shelfLife: null, receiptMinimumLife: null, dispatchMinimumLife: null };

describe('tracking dimensions', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: unknown) {
    return executeCommand(await callerOf(clerk()), command, body);
  }

  interface DimensionFlags {
    lotTracked: boolean;
    expiryRequired: boolean;
    handlingUnitTracked: boolean;
  }

  type LifeFields = Pick<
    SetTrackingDimensionsInput,
    'shelfLife' | 'receiptMinimumLife' | 'dispatchMinimumLife'
  >;

  function setDimensions(
    itemId: string,
    policy: DimensionFlags & LifeFields,
    commandId = uuidv7(),
  ) {
    return run(setTrackingDimensionsCommand, { commandId, itemId, ...policy });
  }

  async function policyOf(itemId: string) {
    const [row] = await asUser(database, clerk(), (tx) =>
      tx.select().from(trackingPolicy).where(eq(trackingPolicy.itemId, itemId)),
    );
    return row;
  }

  function insertPolicy(itemId: string, columns: Partial<typeof trackingPolicy.$inferInsert>) {
    return asUser(database, clerk(), (tx) =>
      tx.insert(trackingPolicy).values({
        id: uuidv7(),
        ...stampInsert(writeStamp(clerk())),
        itemId,
        lotTracked: true,
        ...columns,
      }),
    );
  }

  async function receiveOne(itemId: string): Promise<string> {
    const bin = await seedLocation('storage');
    const received = await receiveStockAt(itemId, bin, qty('1', 'NAR'));
    const stockKeyId = received.data.lines[0]?.toStockKeyId;
    if (stockKeyId === undefined) {
      throw new Error(`Receipt for item ${itemId} stored no stock key.`);
    }
    return stockKeyId;
  }

  async function seedItemFor(user: SeededUser): Promise<string> {
    const item = sampleItem({ code: `ITEM-${uuidv7().slice(-6)}` });
    await asUser(database, user, (tx) =>
      applyItemChange({
        tx,
        tenantId: user.tenantId,
        change: { item, variant: sampleVariant(item.id) },
      }),
    );
    return item.id;
  }

  it('INV-M2-T07 TC1 stores lot tracking with expiry and bumps the version', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const absentId = uuidv7();
    const before = await asUser(database, clerk(), (tx) =>
      findTrackingDimensionsForItems(tx, [itemId, absentId]),
    );
    expect(before.get(itemId)).toEqual({
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: false,
    });
    expect(before.get(absentId)).toEqual({
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: false,
    });

    const flags = { lotTracked: true, expiryRequired: true, handlingUnitTracked: false };
    const commandId = uuidv7();
    const first = await setDimensions(itemId, flags, commandId);
    expect(first.data).toEqual({
      commandId,
      itemId,
      ...flags,
      ...noLifeRules,
      lotConversion: null,
    });
    expect(await policyOf(itemId)).toMatchObject({
      ...flags,
      inspectionRequired: false,
      version: 1,
    });

    const audits = await asUser(database, clerk(), (tx) =>
      tx
        .select({ fieldName: auditEntryProbe.fieldName })
        .from(auditEntryProbe)
        .where(
          and(eq(auditEntryProbe.entity, 'tracking_policy'), eq(auditEntryProbe.entityId, itemId)),
        ),
    );
    expect(audits.map((row) => row.fieldName)).toEqual(
      expect.arrayContaining(['lot_tracked', 'expiry_required', 'handling_unit_tracked']),
    );

    const second = await setDimensions(itemId, flags);
    expect(second.data).toMatchObject(flags);
    expect((await policyOf(itemId))?.version).toBe(2);
  });

  it('#966 TC2 tells purchasing per item whether it is kept in handling units, and no for an item with no policy', async () => {
    const keptId = await seedItem({ unit: 'NAR' });
    const looseId = await seedItem({ unit: 'NAR' });
    await setDimensions(keptId, {
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
    });

    const kept = await asUser(database, clerk(), (tx) =>
      readItemsKeptInUnits(tx, [keptId, looseId, uuidv7()]),
    );

    expect(kept.get(keptId)).toBe(true);
    expect(kept.get(looseId)).toBe(false);
  });

  it('#1407 TC1 tells purchasing per item whether it is tracked by lot, and no for an item with no policy', async () => {
    const trackedId = await seedItem({ unit: 'NAR' });
    const untrackedId = await seedItem({ unit: 'NAR' });
    await setDimensions(trackedId, {
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    });

    const tracked = await asUser(database, clerk(), (tx) =>
      readItemsTrackedByLot(tx, [trackedId, untrackedId]),
    );

    expect(tracked).toEqual(
      new Map([
        [trackedId, true],
        [untrackedId, false],
      ]),
    );
  });

  it('INV-M2-T07 TC2 refuses lot tracking while unlotted stock is on hand', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const stockKeyId = await receiveOne(itemId);
    const flags = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
    const commandId = uuidv7();
    await expect(setDimensions(itemId, flags, commandId)).rejects.toMatchObject({
      refusalCode: 'tracking_change_strands_stock',
      fields: [{ field: 'lotTracked', message: expect.stringContaining(itemId) }],
    });
    expect(await policyOf(itemId)).toBeUndefined();

    await run(scrapCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-03',
      reasonCode: 'write_off',
      lines: [{ stockKeyId, quantity: qty('1', 'NAR') }],
    });
    const stored = await setDimensions(itemId, flags, commandId);
    expect(stored.data).toEqual({
      commandId,
      itemId,
      ...flags,
      ...noLifeRules,
      lotConversion: null,
    });
    expect(await policyOf(itemId)).toMatchObject(flags);
  });

  it('INV-M2-T07 TC3 refuses handling-unit tracking while untracked stock is on hand', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await receiveOne(itemId);
    const flags = { lotTracked: false, expiryRequired: false, handlingUnitTracked: true };
    await expect(setDimensions(itemId, flags)).rejects.toMatchObject({
      refusalCode: 'tracking_change_strands_stock',
      fields: [{ field: 'handlingUnitTracked', message: expect.stringContaining(itemId) }],
    });
    expect(await policyOf(itemId)).toBeUndefined();
  });

  it('INV-M2-T07 TC4 refuses expiry required without lot tracking', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await expectPostgres('23514', () =>
      asUser(database, clerk(), (tx) =>
        tx.insert(trackingPolicy).values({
          id: uuidv7(),
          ...stampInsert(writeStamp(clerk())),
          itemId,
          lotTracked: false,
          expiryRequired: true,
          handlingUnitTracked: false,
        }),
      ),
    );
  });

  it.each([
    { name: 'shelf life amount with no unit', columns: { shelfLifeAmount: 24 } },
    { name: 'shelf life unit with no amount', columns: { shelfLifeUnit: 'month' } },
    { name: 'receipt minimum with no unit', columns: { receiptMinLifeAmount: 6 } },
    { name: 'dispatch minimum with no unit', columns: { dispatchMinLifeAmount: 90 } },
  ])('#1543 TC1 refuses a $name', async ({ columns }) => {
    const itemId = await seedItem({ unit: 'NAR' });
    await expectPostgres('23514', () => insertPolicy(itemId, columns));
  });

  it.each([
    { name: 'shelf life of 0', columns: { shelfLifeAmount: 0, shelfLifeUnit: 'month' } },
    { name: 'shelf life in years', columns: { shelfLifeAmount: 2, shelfLifeUnit: 'year' } },
    {
      name: 'receipt minimum of 0',
      columns: { receiptMinLifeAmount: 0, receiptMinLifeUnit: 'day' },
    },
    {
      name: 'dispatch minimum in years',
      columns: { dispatchMinLifeAmount: 1, dispatchMinLifeUnit: 'year' },
    },
  ])('#1543 TC2 refuses a $name', async ({ columns }) => {
    const itemId = await seedItem({ unit: 'NAR' });
    await expectPostgres('23514', () => insertPolicy(itemId, columns));
  });

  it.each([
    { name: 'shelf life', columns: { shelfLifeAmount: 24, shelfLifeUnit: 'month' } },
    { name: 'receipt minimum', columns: { receiptMinLifeAmount: 6, receiptMinLifeUnit: 'month' } },
    {
      name: 'dispatch minimum',
      columns: { dispatchMinLifeAmount: 90, dispatchMinLifeUnit: 'day' },
    },
  ])('#1543 TC3 refuses a $name on an item not tracked by lot', async ({ columns }) => {
    const itemId = await seedItem({ unit: 'NAR' });
    await expectPostgres('23514', () => insertPolicy(itemId, { ...columns, lotTracked: false }));
  });

  it('#1543 TC4 stores a shelf life of 24 months on an item tracked by lot', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await insertPolicy(itemId, { shelfLifeAmount: 24, shelfLifeUnit: 'month' });
    expect(await policyOf(itemId)).toMatchObject({
      shelfLifeAmount: 24,
      shelfLifeUnit: 'month',
      receiptMinLifeAmount: null,
      receiptMinLifeUnit: null,
      dispatchMinLifeAmount: null,
      dispatchMinLifeUnit: null,
    });
  });

  const lotTrackedOnly = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };

  function lifeRulesFor(itemIds: readonly string[]) {
    return asUser(database, clerk(), (tx) => findLifeRulesForItems(tx, itemIds));
  }

  it('#1544 TC1 saves a shelf life and both minimums, and shows them in the answer and the audit', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const life = {
      shelfLife: { amount: 24, unit: 'month' },
      receiptMinimumLife: { amount: 6, unit: 'month' },
      dispatchMinimumLife: { amount: 90, unit: 'day' },
    } as const;

    const saved = await setDimensions(itemId, { ...lotTrackedOnly, ...life });

    expect(saved.data).toMatchObject(life);
    expect((await lifeRulesFor([itemId])).get(itemId)).toEqual(life);
    const audits = await asUser(database, clerk(), (tx) =>
      tx
        .select({ fieldName: auditEntryProbe.fieldName, after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entityId, itemId)),
    );
    expect(audits).toEqual(
      expect.arrayContaining([
        { fieldName: 'shelf_life_amount', after: 24 },
        { fieldName: 'shelf_life_unit', after: 'month' },
        { fieldName: 'receipt_min_life_amount', after: 6 },
        { fieldName: 'receipt_min_life_unit', after: 'month' },
        { fieldName: 'dispatch_min_life_amount', after: 90 },
        { fieldName: 'dispatch_min_life_unit', after: 'day' },
      ]),
    );
  });

  it.each(['shelfLife', 'receiptMinimumLife', 'dispatchMinimumLife'] as const)(
    '#1544 TC2 refuses %s on an item not tracked by lot and writes nothing',
    async (field) => {
      const itemId = await seedItem({ unit: 'NAR' });
      await expect(
        setDimensions(itemId, {
          ...lotTrackedOnly,
          lotTracked: false,
          [field]: { amount: 24, unit: 'month' },
        }),
      ).rejects.toMatchObject({ fields: [{ field }] });
      expect(await policyOf(itemId)).toBeUndefined();
    },
  );

  it('#1544 TC3 clears the shelf life and the minimums when a later save leaves them out', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const span = { amount: 6, unit: 'month' } as const;
    await setDimensions(itemId, {
      ...lotTrackedOnly,
      shelfLife: span,
      receiptMinimumLife: span,
      dispatchMinimumLife: span,
    });

    const second = await setDimensions(itemId, lotTrackedOnly);

    expect(second.data).toMatchObject(noLifeRules);
    expect((await lifeRulesFor([itemId])).get(itemId)).toEqual(noLifeRules);
  });

  it('#1544 TC4 turns lot tracking off only without a shelf life, which it clears', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const shelfLife = { amount: 24, unit: 'month' } as const;
    await setDimensions(itemId, { ...lotTrackedOnly, shelfLife });
    const untracked = { ...lotTrackedOnly, lotTracked: false };

    await expect(setDimensions(itemId, { ...untracked, shelfLife })).rejects.toMatchObject({
      fields: [{ field: 'shelfLife' }],
    });
    expect(await policyOf(itemId)).toMatchObject({ lotTracked: true, shelfLifeAmount: 24 });

    await setDimensions(itemId, untracked);
    expect(await policyOf(itemId)).toMatchObject({ lotTracked: false, shelfLifeAmount: null });
  });

  it('#1544 TC5 gives no life rules for an item with no policy or with none set', async () => {
    const withoutPolicy = await seedItem({ unit: 'NAR' });
    const withoutLife = await seedItem({ unit: 'NAR' });
    await setDimensions(withoutLife, lotTrackedOnly);

    const rules = await lifeRulesFor([withoutPolicy, withoutLife]);

    expect(rules.get(withoutPolicy)).toEqual(noLifeRules);
    expect(rules.get(withoutLife)).toEqual(noLifeRules);
  });

  it('INV-M2-T07 TC5 leaves the other policy flags untouched', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const flags = { lotTracked: true, expiryRequired: true, handlingUnitTracked: false };
    await run(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
    await setDimensions(itemId, flags);
    expect(await policyOf(itemId)).toMatchObject({ ...flags, inspectionRequired: true });

    await run(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: false,
    });
    expect(await policyOf(itemId)).toMatchObject({ ...flags, inspectionRequired: false });
  });

  it('INV-M2-T07 TC6 replays, refuses a changed body, and hides another tenant item', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const commandId = uuidv7();
    const body = {
      commandId,
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    };
    const first = await run(setTrackingDimensionsCommand, body);
    const replay = await run(setTrackingDimensionsCommand, body);
    expect(replay.data).toEqual(first.data);
    expect((await policyOf(itemId))?.version).toBe(1);
    await expect(
      run(setTrackingDimensionsCommand, { ...body, handlingUnitTracked: true }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await policyOf(itemId)).toMatchObject({
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
      version: 1,
    });

    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('The fixture needs a second tenant.');
    }
    const foreignItemId = await seedItemFor(otherTenant.users.corporate);
    await expect(
      run(setTrackingDimensionsCommand, {
        commandId: uuidv7(),
        itemId: foreignItemId,
        lotTracked: true,
        expiryRequired: false,
        handlingUnitTracked: false,
      }),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'itemId',
          message: expect.stringContaining(itemMasterMessages.itemNotFound),
        },
      ],
    });
    const [foreignPolicy] = await asUser(database, otherTenant.users.corporate, (tx) =>
      tx.select().from(trackingPolicy).where(eq(trackingPolicy.itemId, foreignItemId)),
    );
    expect(foreignPolicy).toBeUndefined();
  });

  it('INV-M2-T07 refuses a company or branch user and stores no tracking policy', async () => {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('The fixture needs a tenant.');
    }
    const companyUser = tenant.users.company[0];
    const branchUser = tenant.users.branch[0];
    const firstCompany = tenant.companies[0];
    const otherBranch = tenant.branches[1];
    if (!companyUser || !branchUser || !firstCompany || !otherBranch) {
      throw new Error('The fixture needs a company user, a branch user and a second branch.');
    }
    if (otherBranch.companyId === firstCompany.id) {
      throw new Error(`Branch ${otherBranch.id} belongs to the first company.`);
    }
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage', 1);
    await receiveStockAt(itemId, bin, { ...qty('1', 'NAR'), onBranch: 1 });
    const flags = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
    const scopeMessage =
      'Setting tracking dimensions needs a scope that covers every branch of the tenant.';
    for (const user of [companyUser, branchUser]) {
      await expect(
        executeCommand(await callerOf(user), setTrackingDimensionsCommand, {
          commandId: uuidv7(),
          itemId,
          ...flags,
        }),
      ).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [{ field: 'itemId', message: expect.stringContaining(scopeMessage) }],
      });
    }
    expect(await policyOf(itemId)).toBeUndefined();
  });

  it('INV-M2-T07 refuses a corporate user when stock outside the first company would strand', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage', 1);
    await receiveStockAt(itemId, bin, { ...qty('1', 'NAR'), onBranch: 1 });
    const flags = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
    await expect(setDimensions(itemId, flags)).rejects.toMatchObject({
      refusalCode: 'tracking_change_strands_stock',
      fields: [{ field: 'lotTracked', message: expect.stringContaining(itemId) }],
    });
    expect(await policyOf(itemId)).toBeUndefined();
  });
});
