import { and, count, eq } from 'drizzle-orm';
import {
  entryDecimalsErrors,
  handlingUnitErrors,
  inventoryCommandErrors,
  trackingErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import type { CommandDefinition } from '@loomtiq/write';
import {
  packCommand,
  readLedger,
  receiveStockCommand,
  reverseMovementCommand,
  setTrackingDimensionsCommand,
  transferCommand,
  unpackCommand,
} from '../../index';
import { attributeDefinitionsPackSchema, handlingUnitTypesPackSchema } from '../../domain';
import { attributeValue } from '../../infra/attribute-value-schema';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, movementLine, stockKey } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  runCommand,
  receiveStockAt,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { connectedDecimals } from './entry-commands-fixture';
import { unitReads } from './handling-unit-fixtures';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const DAY = '2026-12-17';
const RED = { code: 'attr_a', value: 'red', source: 'supplier' };

/** The fixture's default grants have no pack or unpack; this spec names what it runs. */
const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.tracking-policy.save',
  'inventory.pack.save',
  'inventory.unpack.save',
  'inventory.transfer.save',
  'inventory.reversal.save',
]);

const database = useTestDatabase();
const { storedUnit } = unitReads(database);
useFixtureDatabase(database);

const packPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_a',
          messageKey: 'pack.attr_a',
          appliesTo: ['handling_unit'],
          valueType: 'text',
          sources: ['supplier'],
        },
      ],
    }).attributes,
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        { key: 'type_crate', messageKey: 'pack.crate', maxContentKeys: 5 },
        {
          key: 'type_box',
          messageKey: 'pack.box',
          maxContentKeys: 5,
          requiredAttributes: ['attr_a'],
        },
        { key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 },
        { key: 'type_none', messageKey: 'pack.none', maxContentKeys: 0 },
      ],
    }).types,
  }),
};

function run<Input, Result>(command: CommandDefinition<Input, Result>, body: unknown) {
  return runCommand(command, body, GRANTED);
}

const nar = (value: string) => ({ value, unit: 'NAR' });

async function unitItem(handlingUnitTracked = true) {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked: false, expiryRequired: false, handlingUnitTracked };
  await run(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

function firstKeyOf(posted: { lines: readonly { toStockKeyId: string }[] }): string {
  const [line] = posted.lines;
  if (line === undefined) {
    throw new Error('The posting returned no line.');
  }
  return line.toStockKeyId;
}

/** Receives into a unit and returns the unit's stock key. */
async function receiveInto(
  stock: { itemId: string; placeId: string; quantity?: string },
  unit: { code: string; typeKey?: string },
  branch: 0 | 1 = 0,
) {
  const { data: received } = await run(
    receiveStockCommand({ branchId: branchId(branch), ports: packPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: null,
      lines: [
        {
          itemId: stock.itemId,
          variantId: null,
          quantity: nar(stock.quantity ?? '10'),
          toLocationId: stock.placeId,
          handlingUnit: { code: unit.code, typeKey: unit.typeKey ?? 'type_crate' },
        },
      ],
    },
  );
  return firstKeyOf(received);
}

function unpack(lines: { stockKeyId: string; quantity: string }[], commandId = uuidv7()) {
  return run(unpackCommand({ branchId: branchId(), ports: packPorts }), {
    commandId,
    businessDate: DAY,
    lines: lines.map(({ stockKeyId, quantity }) => ({ stockKeyId, quantity: nar(quantity) })),
  });
}

function pack(target: Record<string, unknown>, stockKeyIds: string[], commandId = uuidv7()) {
  return run(packCommand({ branchId: branchId(), ports: packPorts }), {
    commandId,
    businessDate: DAY,
    handlingUnit: target,
    lines: stockKeyIds.map((stockKeyId) => ({ stockKeyId, quantity: nar('10') })),
  });
}

function reverse(movementId: string) {
  return run(reverseMovementCommand({ branchId: branchId(), ports: packPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'correction',
    movementId,
  });
}

/** Loose stock of a handling-unit-tracked item: received into a crate, then unpacked whole. */
async function looseKey(itemId: string, placeId: string, crateCode: string): Promise<string> {
  const crateKey = await receiveInto({ itemId, placeId }, { code: crateCode });
  const { data: unpacked } = await unpack([{ stockKeyId: crateKey, quantity: '10' }]);
  return firstKeyOf(unpacked);
}

async function keyRow(stockKeyId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(stockKey).where(eq(stockKey.id, stockKeyId)),
  );
  if (row === undefined) {
    throw new Error(`No stock key ${stockKeyId} is stored.`);
  }
  return row;
}

async function movementTypeOf(movementId: string): Promise<string | undefined> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ type: movement.movementType }).from(movement).where(eq(movement.id, movementId)),
  );
  return row?.type;
}

async function snapshot() {
  const [units] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(handlingUnit),
  );
  const [values] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(attributeValue),
  );
  return {
    units: units?.total ?? 0,
    attributeValues: values?.total ?? 0,
    movements: await countRows(movement),
    lines: await countRows(movementLine),
  };
}

describe('pack and unpack', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T13 TC1 and TC8 packs two loose keys into a new box made in the posting branch', async () => {
    const firstItem = await unitItem();
    const secondItem = await unitItem();
    const bay = await seedLocation('storage');
    const firstLoose = await looseKey(firstItem, bay, 'S1');
    const secondLoose = await looseKey(secondItem, bay, 'S2');

    const { data: packed } = await pack(
      { kind: 'new', code: 'B1', typeKey: 'type_box', attributes: [RED] },
      [firstLoose, secondLoose],
    );

    const box = await storedUnit('B1');
    expect(box).toMatchObject({ branchId: branchId(), parentHandlingUnitId: null });
    expect(packed.handlingUnitId).toBe(box.id);
    expect(await movementTypeOf(packed.movementId)).toBe('pack');
    expect(packed.lines).toHaveLength(2);
    for (const [index, fromKeyId] of [firstLoose, secondLoose].entries()) {
      const line = packed.lines[index];
      if (line === undefined) {
        throw new Error(`The pack returned no line ${index}.`);
      }
      expect(line.fromStockKeyId).toBe(fromKeyId);
      const from = await keyRow(fromKeyId);
      const to = await keyRow(line.toStockKeyId);
      expect(to).toMatchObject({
        handlingUnitId: box.id,
        itemId: from.itemId,
        locationId: from.locationId,
        status: from.status,
        statusReason: from.statusReason,
      });
      expect(await balanceOf(fromKeyId)).toBe('0.000000');
      expect(await balanceOf(line.toStockKeyId)).toBe('10.000000');
    }
    const values = await asUser(database, clerk(), (tx) =>
      tx.select().from(attributeValue).where(eq(attributeValue.handlingUnitId, box.id)),
    );
    expect(values).toHaveLength(1);
    const unitAudit = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(
          and(eq(auditEntryProbe.entity, 'handling_unit'), eq(auditEntryProbe.entityId, box.id)),
        ),
    );
    expect(unitAudit.map((row) => row.fieldName)).toEqual(
      expect.arrayContaining(['code', 'type_key', 'parent_handling_unit_id']),
    );
  });

  it('INV-M2-T13 TC2 refuses stock at another place than its unit, and two places in one new unit', async () => {
    const itemId = await unitItem();
    const placeA = await seedLocation('storage');
    const placeB = await seedLocation('storage');
    await receiveInto({ itemId, placeId: placeA }, { code: 'S1' });
    const looseAtA = await looseKey(itemId, placeA, 'S2');
    const looseAtB = await looseKey(itemId, placeB, 'S3');
    const holder = await storedUnit('S1');
    const before = await snapshot();

    await expect(
      pack({ kind: 'existing', handlingUnitId: holder.id }, [looseAtB]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    await expect(
      pack({ kind: 'new', code: 'S9', typeKey: 'type_crate' }, [looseAtA, looseAtB]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'lines.1.stockKeyId' }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    { typeKey: 'type_roll', held: true, detail: 'R1: 2 > 1' },
    { typeKey: 'type_none', held: false, detail: 'R1: 1 > 0' },
  ])(
    'INV-M2-T13 TC3 refuses packing into a full $typeKey unit',
    async ({ typeKey, held, detail }) => {
      const heldItem = await unitItem();
      const packedItem = await unitItem();
      const bay = await seedLocation('storage');
      if (held) {
        await receiveInto({ itemId: heldItem, placeId: bay }, { code: 'R1', typeKey });
      }
      const loose = await looseKey(packedItem, bay, 'S1');
      const target = held
        ? { kind: 'existing', handlingUnitId: (await storedUnit('R1')).id }
        : { kind: 'new', code: 'R1', typeKey };
      const before = await snapshot();
      await expect(pack(target, [loose])).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.full.code,
        fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining(detail) }],
      });
      expect(await snapshot()).toEqual(before);
    },
  );

  interface RefusalSetup {
    readonly loose: string;
    readonly untrackedLoose: string;
    readonly crateKey: string;
    readonly crateId: string;
    readonly otherBranchUnitId: string;
  }

  async function refusalSetup(): Promise<RefusalSetup> {
    const itemId = await unitItem();
    const untrackedItem = await unitItem(false);
    const bay = await seedLocation('storage');
    const otherBay = await seedLocation('storage', 1);
    const crateKey = await receiveInto({ itemId, placeId: bay }, { code: 'S1' });
    const loose = await looseKey(itemId, bay, 'S2');
    await receiveInto({ itemId, placeId: otherBay }, { code: 'X1' }, 1);
    const { data: received } = await run(
      receiveStockCommand({ branchId: branchId(), ports: packPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        sourceDocument: null,
        lines: [{ itemId: untrackedItem, variantId: null, quantity: nar('10'), toLocationId: bay }],
      },
    );
    return {
      loose,
      untrackedLoose: firstKeyOf(received),
      crateKey,
      crateId: (await storedUnit('S1')).id,
      otherBranchUnitId: (await storedUnit('X1')).id,
    };
  }

  const boxOf = (code: string) => ({ kind: 'new', code, typeKey: 'type_box', attributes: [RED] });

  it.each([
    {
      name: 'a new code that exists',
      target: () => ({ ...boxOf('S1'), typeKey: 'type_crate' }),
      key: (setup: RefusalSetup) => setup.loose,
      field: 'handlingUnit.code',
      refusal: undefined,
    },
    {
      name: 'a new unit with a parent',
      target: () => ({ ...boxOf('B9'), parent: { code: 'P1', typeKey: 'type_crate' } }),
      key: (setup: RefusalSetup) => setup.loose,
      field: 'handlingUnit.parent',
      refusal: inventoryCommandErrors.notSupportedYet.code,
    },
    {
      name: 'an unknown type',
      target: () => ({ ...boxOf('B9'), typeKey: 'type_unknown' }),
      key: (setup: RefusalSetup) => setup.loose,
      field: 'handlingUnit.typeKey',
      refusal: undefined,
    },
    {
      name: 'a missing required attribute',
      target: () => ({ ...boxOf('B9'), attributes: [] }),
      key: (setup: RefusalSetup) => setup.loose,
      field: 'handlingUnit.attributes',
      refusal: trackingErrors.attributeRequired.code,
    },
    {
      name: 'an existing unit of another branch',
      target: (setup: RefusalSetup) => ({
        kind: 'existing',
        handlingUnitId: setup.otherBranchUnitId,
      }),
      key: (setup: RefusalSetup) => setup.loose,
      field: 'handlingUnit.handlingUnitId',
      refusal: handlingUnitErrors.notHere.code,
    },
    {
      name: 'an untracked item',
      target: () => boxOf('B9'),
      key: (setup: RefusalSetup) => setup.untrackedLoose,
      field: 'lines.0.stockKeyId',
      refusal: trackingErrors.handlingUnitNotTracked.code,
    },
    {
      name: 'a key already in the target',
      target: (setup: RefusalSetup) => ({ kind: 'existing', handlingUnitId: setup.crateId }),
      key: (setup: RefusalSetup) => setup.crateKey,
      field: 'lines.0.stockKeyId',
      refusal: undefined,
    },
  ])('INV-M2-T13 TC4 refuses $name at its field', async ({ target, key, field, refusal }) => {
    const setup = await refusalSetup();
    const before = await snapshot();
    await expect(pack(target(setup), [key(setup)])).rejects.toMatchObject({
      ...(refusal === undefined ? {} : { refusalCode: refusal }),
      fields: [{ field }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T13 TC5 and TC8 unpacks part of a unit key to loose stock that a transfer accepts', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const otherBay = await seedLocation('storage');
    const unitKey = await receiveInto({ itemId, placeId: bay, quantity: '100' }, { code: 'S1' });

    const { data: unpacked } = await unpack([{ stockKeyId: unitKey, quantity: '30' }]);

    expect(await movementTypeOf(unpacked.movementId)).toBe('unpack');
    const looseKeyId = firstKeyOf(unpacked);
    const unitRow = await keyRow(unitKey);
    expect(await keyRow(looseKeyId)).toMatchObject({
      handlingUnitId: null,
      locationId: unitRow.locationId,
      status: unitRow.status,
      statusReason: unitRow.statusReason,
    });
    expect(await balanceOf(unitKey)).toBe('70.000000');
    expect(await balanceOf(looseKeyId)).toBe('30.000000');

    const transfer = (stockKeyId: string) =>
      run(transferCommand({ branchId: branchId(), ports: packPorts }), {
        commandId: uuidv7(),
        businessDate: DAY,
        lines: [{ stockKeyId, quantity: nar('10'), toLocationId: otherBay }],
      });
    await transfer(looseKeyId);
    expect(await balanceOf(looseKeyId)).toBe('20.000000');
    await expect(transfer(unitKey)).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.moveRequired.code,
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
  });

  it('INV-M2-T13 TC6 refuses unpacking stock that is in no unit', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const loose = await looseKey(itemId, bay, 'S1');
    const before = await snapshot();
    await expect(unpack([{ stockKeyId: loose, quantity: '1' }])).rejects.toMatchObject({
      fields: [
        { field: 'lines.0.stockKeyId', message: expect.stringContaining('not in a handling unit') },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T13 TC7 reverses a pack and an unpack, and the room check applies to the reversal', async () => {
    const itemId = await unitItem();
    const refillItem = await unitItem();
    // Its own item, so the unpack's loose key is not the pack's loose key from above.
    const unpackItem = await unitItem();
    const bay = await seedLocation('storage');
    const loose = await looseKey(itemId, bay, 'S1');
    const { data: packed } = await pack(boxOf('B1'), [loose]);
    await reverse(packed.movementId);
    expect(await balanceOf(loose)).toBe('10.000000');
    expect(await balanceOf(firstKeyOf(packed))).toBe('0.000000');

    const unitKey = await receiveInto(
      { itemId: unpackItem, placeId: bay, quantity: '100' },
      { code: 'S2' },
    );
    const { data: unpacked } = await unpack([{ stockKeyId: unitKey, quantity: '30' }]);
    await reverse(unpacked.movementId);
    expect(await balanceOf(unitKey)).toBe('100.000000');
    expect(await balanceOf(firstKeyOf(unpacked))).toBe('0.000000');

    const rollKey = await receiveInto(
      { itemId, placeId: bay },
      { code: 'R1', typeKey: 'type_roll' },
    );
    const { data: emptied } = await unpack([{ stockKeyId: rollKey, quantity: '10' }]);
    await receiveInto({ itemId: refillItem, placeId: bay }, { code: 'R1', typeKey: 'type_roll' });
    const before = await snapshot();
    await expect(reverse(emptied.movementId)).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'lines.0.stockKeyId', message: expect.stringContaining('R1: 2 > 1') }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T13 TC10 refuses a key or a unit of another branch for both commands', async () => {
    const itemId = await unitItem();
    const otherBay = await seedLocation('storage', 1);
    const otherUnitKey = await receiveInto({ itemId, placeId: otherBay }, { code: 'X1' }, 1);
    const before = await snapshot();
    await expect(unpack([{ stockKeyId: otherUnitKey, quantity: '1' }])).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    await expect(pack(boxOf('B9'), [otherUnitKey])).rejects.toMatchObject({
      fields: [{ field: 'lines.0.stockKeyId' }],
    });
    await expect(
      pack({ kind: 'existing', handlingUnitId: (await storedUnit('X1')).id }, [otherUnitKey]),
    ).rejects.toMatchObject({ refusalCode: handlingUnitErrors.notHere.code });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T13 TC10 replays a pack and an unpack, and refuses a changed body', async () => {
    const itemId = await unitItem();
    const bay = await seedLocation('storage');
    const unitKey = await receiveInto({ itemId, placeId: bay, quantity: '100' }, { code: 'S1' });

    const unpackId = uuidv7();
    const firstUnpack = await unpack([{ stockKeyId: unitKey, quantity: '10' }], unpackId);
    const replayedUnpack = await unpack([{ stockKeyId: unitKey, quantity: '10' }], unpackId);
    expect(replayedUnpack.data).toEqual(firstUnpack.data);
    await expect(unpack([{ stockKeyId: unitKey, quantity: '11' }], unpackId)).rejects.toMatchObject(
      {
        code: 'idempotency_conflict',
      },
    );

    const loose = firstKeyOf(firstUnpack.data);
    const packId = uuidv7();
    const firstPack = await pack(boxOf('B1'), [loose], packId);
    const afterPack = await snapshot();
    const replayedPack = await pack(boxOf('B1'), [loose], packId);
    expect(replayedPack.data).toEqual(firstPack.data);
    await expect(pack(boxOf('B2'), [loose], packId)).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
    expect(await snapshot()).toEqual(afterPack);
    expect(await balanceOf(unitKey)).toBe('90.000000');
  });

  it('#991 TC3 reads a pack at one place as out for the loose key and in for the key in the unit', async () => {
    const itemId = await unitItem();
    const looseKeyId = await looseKey(itemId, await seedLocation('storage'), 'CR-FROM');
    const { data: packed } = await pack({ kind: 'new', code: 'CR-TO', typeKey: 'type_crate' }, [
      looseKeyId,
    ]);
    const packRowsOf = async (stockKeyId: string) => {
      const query = { stockKeyId, movementType: 'pack', pageSize: 50 };
      return (await readLedger(stockReaderOf(database, clerk()), stockReadPorts(), query)).rows;
    };

    const quantity = nar('10');
    expect(await packRowsOf(looseKeyId)).toMatchObject([{ direction: 'out', quantity }]);
    expect(await packRowsOf(firstKeyOf(packed))).toMatchObject([{ direction: 'in', quantity }]);
  });
});

describe('#968 pack and unpack typed quantities', () => {
  const OLD_FRACTION = '10.5';

  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  /** A crate of old stock that holds a fraction, as a unit that allowed it left it. */
  async function oldCrate() {
    const known = new Set(unitCodeOf.keys());
    const itemId = await seedItem({ unit: 'KGM' });
    await run(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
    });
    const placeId = await seedLocation('storage');
    const { data: received } = await run(
      receiveStockCommand({ branchId: branchId(), ports: packPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        sourceDocument: null,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: { value: OLD_FRACTION, unit: 'KGM' },
            toLocationId: placeId,
            handlingUnit: { code: 'CR-OLD', typeKey: 'type_crate' },
          },
        ],
      },
    );
    for (const unitId of unitCodeOf.keys()) {
      if (!known.has(unitId)) {
        unitCodeOf.set(unitId, 'NAR');
      }
    }
    return { crateKey: firstKeyOf(received) };
  }

  const tooPrecise = (field: string) => ({
    refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    fields: [{ field }],
  });

  it('#968 TC1 refuses part of an old fractional crate on unpack and takes the whole rest', async () => {
    const { crateKey } = await oldCrate();

    await expect(unpack([{ stockKeyId: crateKey, quantity: '5.25' }])).rejects.toMatchObject(
      tooPrecise('lines.0.quantity'),
    );
    const { data: unpacked } = await unpack([{ stockKeyId: crateKey, quantity: OLD_FRACTION }]);

    expect(await balanceOf(firstKeyOf(unpacked))).toBe('10.500000');
    expect(await balanceOf(crateKey)).toBe('0.000000');
  });

  it('#968 TC1 refuses 10.5 of new whole stock on unpack', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');
    const crateKey = await receiveInto({ itemId, placeId }, { code: 'CR-NEW' });

    await expect(unpack([{ stockKeyId: crateKey, quantity: OLD_FRACTION }])).rejects.toMatchObject(
      tooPrecise('lines.0.quantity'),
    );
  });

  it('#968 TC3 packs the whole rest of an old fractional key and refuses part of it', async () => {
    const { crateKey } = await oldCrate();
    const { data: unpacked } = await unpack([{ stockKeyId: crateKey, quantity: OLD_FRACTION }]);
    const looseKey = firstKeyOf(unpacked);
    const packInto = (code: string, quantity: string) =>
      run(packCommand({ branchId: branchId(), ports: packPorts }), {
        commandId: uuidv7(),
        businessDate: DAY,
        handlingUnit: { kind: 'new', code, typeKey: 'type_crate' },
        lines: [{ stockKeyId: looseKey, quantity: nar(quantity) }],
      });

    await expect(packInto('CR-PART', '5.25')).rejects.toMatchObject(tooPrecise('lines.0.quantity'));
    const { data: packed } = await packInto('CR-WHOLE', OLD_FRACTION);

    expect(await balanceOf(looseKey)).toBe('0.000000');
    expect(packed.handlingUnitId).toBe((await storedUnit('CR-WHOLE')).id);
  });

  /** A quantity of loose stock entered in a branch whose external system keeps `mapped` decimals. */
  interface ConnectedEntry {
    readonly stockKeyId: string;
    readonly value: string;
    readonly mapped: Readonly<Record<string, number>>;
  }
  const connectedFactory = ({ mapped }: ConnectedEntry) => ({
    branchId: branchId(),
    ports: { ...packPorts, entryDecimals: connectedDecimals(mapped) },
  });
  const kilogramsOf = ({ stockKeyId, value }: ConnectedEntry) => [
    { stockKeyId, quantity: { value, unit: 'KGM' } },
  ];

  it.each([
    {
      name: 'pack',
      enter: (entry: ConnectedEntry): Promise<unknown> =>
        run(packCommand(connectedFactory(entry)), {
          commandId: uuidv7(),
          businessDate: DAY,
          handlingUnit: { kind: 'new', code: 'CR-LIMIT', typeKey: 'type_crate' },
          lines: kilogramsOf(entry),
        }),
    },
    {
      name: 'unpack',
      enter: (entry: ConnectedEntry): Promise<unknown> =>
        run(unpackCommand(connectedFactory(entry)), {
          commandId: uuidv7(),
          businessDate: DAY,
          lines: kilogramsOf(entry),
        }),
    },
  ])(
    '#1293 TC1 and TC2 refuse too many decimals and an unmapped unit on $name in a connected branch',
    async ({ enter }) => {
      const itemId = await seedItem({ unit: 'KGM' });
      const placeId = await seedLocation('storage');
      const received = await receiveStockAt(itemId, placeId, { value: '10', unit: 'KGM' });
      const stockKeyId = firstKeyOf(received.data);

      await expect(enter({ stockKeyId, value: '1.235', mapped: { KGM: 2 } })).rejects.toMatchObject(
        tooPrecise('lines.0.quantity'),
      );
      await expect(enter({ stockKeyId, value: '1', mapped: {} })).rejects.toMatchObject({
        refusalCode: entryDecimalsErrors.unitNotMapped.code,
        fields: [{ field: 'lines.0.quantity' }],
      });
    },
  );
});
