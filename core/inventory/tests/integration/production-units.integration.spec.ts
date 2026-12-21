import { eq } from 'drizzle-orm';
import { handlingUnitErrors, handlingUnitViewSchema, trackingErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import {
  issueToProductionCommand,
  productionReportCommand,
  receiveStockCommand,
  reverseMovementCommand,
} from '../../index';
import { readHandlingUnit } from '../../application/read-handling-unit';
import { handlingUnitTypesPackSchema } from '../../domain';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, stockKey } from '../../infra/schema';
import { DAY, nar, unitItem, unitPorts, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

/** The shared pack types plus a unit that holds one stock line. */
const producedPorts = {
  ...unitPorts,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        ...unitPorts.trackingDefinitions().handlingUnitTypes,
        { key: 'type_single', messageKey: 'pack.single', maxContentKeys: 1 },
      ],
    }).types,
  }),
};

const BOX = 'type_box';
const SINGLE = 'type_single';

type UnitInput = {
  code: string;
  typeKey: string;
  parent?: { code: string; typeKey: string } | null;
};

function unitOf(code: string, typeKey = BOX, parent?: UnitInput['parent']) {
  return { code, typeKey, parent: parent ?? null, attributes: [] };
}

function producedLine(itemId: string, toLocationId: string, unit?: UnitInput) {
  return {
    itemId,
    variantId: null,
    quantity: nar('10'),
    toLocationId,
    status: 'available',
    ...(unit === undefined ? {} : { handlingUnit: unitOf(unit.code, unit.typeKey, unit.parent) }),
  };
}

/** The same produced line with another quantity. */
function withQuantity(line: ReturnType<typeof producedLine>, value: string) {
  return { ...line, quantity: nar(value) };
}

function reportBody(parts: { consumed?: unknown[]; produced?: unknown[] }, commandId = uuidv7()) {
  return {
    commandId,
    businessDate: DAY,
    sourceDocument: { type: 'job', id: null, code: 'JOB-0001' },
    consumed: parts.consumed ?? [],
    produced: parts.produced ?? [],
  };
}

function report(body: unknown) {
  return runCommand(productionReportCommand({ branchId: branchId(), ports: producedPorts }), body);
}

function produce(produced: unknown[]) {
  return report(reportBody({ produced }));
}

async function looseItem() {
  return seedItem({ unit: 'NAR' });
}

async function keyOf(stockKeyId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ id: stockKey.id, handlingUnitId: stockKey.handlingUnitId })
      .from(stockKey)
      .where(eq(stockKey.id, stockKeyId)),
  );
  expect(rows).toHaveLength(1);
  return { id: stockKeyId, handlingUnitId: rows[0]?.handlingUnitId ?? null };
}

function firstProducedKey(posted: { produced: readonly { toStockKeyId: string }[] }): string {
  const [line] = posted.produced;
  if (line === undefined) {
    throw new Error('The report returned no produced line.');
  }
  return line.toStockKeyId;
}

async function viewOf(code: string) {
  const { id } = await storedUnit(code);
  const view = await readHandlingUnit(stockReaderOf(database, clerk()), stockReadPorts(), id);
  return handlingUnitViewSchema.parse(view);
}

async function stored() {
  const units = await asUser(database, clerk(), (tx) => tx.select().from(handlingUnit));
  return {
    units: units.length,
    movements: await countRows(movement),
    keys: await countRows(stockKey),
  };
}

async function insertAuditFieldsOf(unitId: string): Promise<string[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName, action: auditEntryProbe.action })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entityId, unitId)),
  );
  return rows.filter((row) => row.action === 'insert').map((row) => row.fieldName);
}

describe('production output into handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('FGD-T18 TC1 puts a produced line into the named unit and the unit shows it', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');

    const { data: posted } = await produce([producedLine(itemId, placeId, unitOf('C1'))]);

    const unit = await storedUnit('C1');
    const key = await keyOf(firstProducedKey(posted));
    expect(key.handlingUnitId).toBe(unit.id);
    expect(await balanceOf(key.id)).toBe('10.000000');
    const view = await viewOf('C1');
    expect(view.contents).toHaveLength(1);
    expect(view.contents[0]).toMatchObject({
      item: { id: itemId },
      onHand: { value: '10', unit: 'NAR' },
    });
    expect(view.location).toMatchObject({ id: placeId });
    expect(await insertAuditFieldsOf(unit.id)).toEqual(
      expect.arrayContaining(['code', 'type_key']),
    );
  });

  const presenceCases = [
    {
      name: 'an item kept in units with no unit',
      tracked: true,
      unit: undefined,
      code: trackingErrors.handlingUnitRequired.code,
    },
    {
      name: 'an item not kept in units with a unit',
      tracked: false,
      unit: unitOf('C1'),
      code: trackingErrors.handlingUnitNotTracked.code,
    },
  ];

  for (const refused of presenceCases) {
    it(`FGD-T18 TC2 refuses ${refused.name} at the produced line and stores nothing`, async () => {
      const itemId = refused.tracked ? await unitItem() : await looseItem();
      const placeId = await seedLocation('storage');
      const before = await stored();

      await expect(
        produce([
          {
            ...producedLine(itemId, placeId),
            ...(refused.unit === undefined ? {} : { handlingUnit: refused.unit }),
          },
        ]),
      ).rejects.toMatchObject({
        refusalCode: refused.code,
        fields: [{ field: 'produced.0.handlingUnit' }],
      });

      expect(await stored()).toEqual(before);
    });
  }

  it('FGD-T18 TC2 names the second produced line when only it is refused', async () => {
    const trackedId = await unitItem();
    const placeId = await seedLocation('storage');

    await expect(
      produce([producedLine(trackedId, placeId, unitOf('C1')), producedLine(trackedId, placeId)]),
    ).rejects.toMatchObject({
      refusalCode: trackingErrors.handlingUnitRequired.code,
      fields: [{ field: 'produced.1.handlingUnit' }],
    });
  });

  it('FGD-T18 TC3 makes the parent pallet and nests the unit in it', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');
    const pallet = { code: 'P1', typeKey: 'type_pallet' };

    await produce([
      producedLine(itemId, placeId, { ...unitOf('C1', 'type_carton'), parent: pallet }),
    ]);

    const palletUnit = await storedUnit('P1');
    const nested = await storedUnit('C1');
    expect(palletUnit.parentHandlingUnitId).toBeNull();
    expect(nested.parentHandlingUnitId).toBe(palletUnit.id);
    expect((await viewOf('P1')).children.map((child) => child.code)).toEqual(['C1']);
    expect(await insertAuditFieldsOf(palletUnit.id)).toEqual(expect.arrayContaining(['code']));
  });

  it('FGD-T18 TC3 refuses a parent type that may not hold the unit and stores nothing', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');
    const before = await stored();

    await expect(
      produce([
        producedLine(itemId, placeId, {
          ...unitOf('C1', 'type_carton'),
          parent: { code: 'B9', typeKey: BOX },
        }),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.nestingNotAllowed.code,
      fields: [{ field: 'produced.0.handlingUnit.parent' }],
    });

    expect(await stored()).toEqual(before);
  });

  it('FGD-T18 TC4 holds two produced lines of one unit as two keys', async () => {
    const smallId = await unitItem();
    const largeId = await unitItem();
    const placeId = await seedLocation('storage');

    const { data: posted } = await produce([
      withQuantity(producedLine(smallId, placeId, unitOf('C1')), '4'),
      withQuantity(producedLine(largeId, placeId, unitOf('C1')), '6'),
    ]);

    const unit = await storedUnit('C1');
    const keys = await Promise.all(posted.produced.map((line) => keyOf(line.toStockKeyId)));
    expect(keys.map((key) => key.handlingUnitId)).toEqual([unit.id, unit.id]);
    expect(keys[0]?.id).not.toBe(keys[1]?.id);
    const view = await viewOf('C1');
    expect(view.contents).toHaveLength(2);
    expect(view.contents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          item: expect.objectContaining({ id: smallId }),
          onHand: nar('4'),
        }),
        expect.objectContaining({
          item: expect.objectContaining({ id: largeId }),
          onHand: nar('6'),
        }),
      ]),
    );
  });

  it('FGD-T18 TC4 refuses a second key in a unit that holds one and stores nothing', async () => {
    const firstId = await unitItem();
    const secondId = await unitItem();
    const placeId = await seedLocation('storage');
    const before = await stored();

    await expect(
      produce([
        producedLine(firstId, placeId, unitOf('S1', SINGLE)),
        producedLine(secondId, placeId, unitOf('S1', SINGLE)),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'produced.1.handlingUnit', message: expect.stringContaining('S1: 2 > 1') }],
    });

    expect(await stored()).toEqual(before);
  });

  it('FGD-T18 TC4 refuses a new key in a unit an earlier report filled, but adds to the key it holds', async () => {
    const firstId = await unitItem();
    const secondId = await unitItem();
    const placeId = await seedLocation('storage');
    const { data: first } = await produce([producedLine(firstId, placeId, unitOf('S1', SINGLE))]);

    await expect(
      produce([producedLine(secondId, placeId, unitOf('S1', SINGLE))]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.full.code,
      fields: [{ field: 'produced.0.handlingUnit' }],
    });
    const { data: more } = await produce([
      withQuantity(producedLine(firstId, placeId, unitOf('S1', SINGLE)), '5'),
    ]);

    expect(firstProducedKey(more)).toBe(firstProducedKey(first));
    expect(await balanceOf(firstProducedKey(first))).toBe('15.000000');
  });

  it('FGD-T18 TC5 refuses a unit made in another branch', async () => {
    const itemId = await unitItem();
    const elsewhereId = await seedLocation('storage', 1);
    const placeId = await seedLocation('storage');
    await runCommand(receiveStockCommand({ branchId: branchId(1), ports: producedPorts }), {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: nar('10'),
          toLocationId: elsewhereId,
          handlingUnit: unitOf('C1'),
        },
      ],
    });
    const before = await stored();

    await expect(produce([producedLine(itemId, placeId, unitOf('C1'))])).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'produced.0.handlingUnit.code' }],
    });

    expect(await stored()).toEqual(before);
  });

  it('FGD-T18 TC5 refuses a unit that holds stock at another place, and a unit named at two places', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');
    const otherPlaceId = await seedLocation('storage');
    await produce([producedLine(itemId, placeId, unitOf('C1'))]);
    const before = await stored();

    await expect(produce([producedLine(itemId, otherPlaceId, unitOf('C1'))])).rejects.toMatchObject(
      {
        refusalCode: handlingUnitErrors.notHere.code,
        fields: [{ field: 'produced.0.handlingUnit' }],
      },
    );
    await expect(
      produce([
        producedLine(itemId, placeId, unitOf('C2')),
        producedLine(itemId, otherPlaceId, unitOf('C2')),
      ]),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'produced.1.handlingUnit' }],
    });

    expect(await stored()).toEqual(before);
  });

  it('FGD-T18 TC5 posts consumed and produced lines together, and refuses to reverse a report that names its document', async () => {
    const woundId = await looseItem();
    const itemId = await unitItem();
    const storageId = await seedLocation('storage');
    const floorId = await seedLocation('production');
    const { data: received } = await receiveStockAt(woundId, storageId, qty('8', 'NAR'));
    const { data: issued } = await runCommand(
      issueToProductionCommand({ branchId: branchId(), ports: producedPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        sourceDocument: null,
        lines: [
          {
            stockKeyId: received.lines[0]?.toStockKeyId ?? '',
            quantity: qty('8', 'NAR'),
            toLocationId: floorId,
          },
        ],
      },
    );
    const wipKeyId = issued.lines[0]?.toStockKeyId ?? '';

    const { data: posted } = await report(
      reportBody({
        consumed: [{ stockKeyId: wipKeyId, quantity: qty('8', 'NAR') }],
        produced: [producedLine(itemId, storageId, unitOf('C1'))],
      }),
    );
    const producedKeyId = firstProducedKey(posted);
    expect(await balanceOf(wipKeyId)).toBe('0.000000');
    expect(await balanceOf(producedKeyId)).toBe('10.000000');

    await expect(
      runCommand(reverseMovementCommand({ branchId: branchId(), ports: producedPorts }), {
        commandId: uuidv7(),
        businessDate: DAY,
        reasonCode: 'correction',
        movementId: posted.movementId,
      }),
    ).rejects.toMatchObject({ refusalCode: 'reversal_not_allowed' });

    expect(await balanceOf(wipKeyId)).toBe('0.000000');
    expect(await balanceOf(producedKeyId)).toBe('10.000000');
    expect((await viewOf('C1')).contents).toHaveLength(1);
  });

  it('FGD-T18 TC7 returns the stored result for the same command id and refuses another payload', async () => {
    const itemId = await unitItem();
    const placeId = await seedLocation('storage');
    const body = reportBody({ produced: [producedLine(itemId, placeId, unitOf('C1'))] });

    const first = await report(body);
    const unitsAfterFirst = (await stored()).units;
    const replay = await report(body);

    expect(replay.data).toEqual(first.data);
    expect((await stored()).units).toBe(unitsAfterFirst);
    expect(await countRows(movement)).toBe(1);
    expect(await balanceOf(firstProducedKey(first.data))).toBe('10.000000');
    await expect(
      report({
        ...body,
        produced: [withQuantity(producedLine(itemId, placeId, unitOf('C1')), '11')],
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
