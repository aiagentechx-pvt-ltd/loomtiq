import { count } from 'drizzle-orm';
import { AuthErrorCode } from '@loomtiq/auth';
import {
  handlingUnitErrors,
  moveHandlingUnitsResultSchema,
  nestHandlingUnitResultSchema,
  packResultSchema,
  placeResultSchema,
  recordAttributesResultSchema,
  trackingDimensionsResultSchema,
  trackingErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { httpWriteFailure } from '../../api/write-error.filter';
import { attributeDefinitionsPackSchema } from '../../domain';
import { DAY, nar, pallet, unitPorts, unitReads, type Parent } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  handlingUnitController,
  inventoryHttpRequest,
  inventoryHttpRequestWithPermissions,
  inventoryMovementController,
} from './inventory-http-fixture';
import { stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

/** The unit types of the shared fixture, plus one measured length a unit carries. */
const httpPorts = {
  ...ports,
  ...stockReadPorts(),
  trackingDefinitions: () => ({
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_len',
          messageKey: 'pack.attr_len',
          appliesTo: ['handling_unit'],
          valueType: 'decimal',
          unitCode: 'MTR',
          sources: ['measured'],
        },
      ],
    }).attributes,
    handlingUnitTypes: unitPorts.trackingDefinitions().handlingUnitTypes,
  }),
};

async function auditRows(): Promise<number> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(auditEntryProbe),
  );
  return row?.total ?? 0;
}

const units = () => handlingUnitController(database, { ports: httpPorts });
const movements = () => inventoryMovementController(database, { ports: httpPorts });
const request = () => inventoryHttpRequest(branchId());

async function trackedItem(handlingUnitTracked = true) {
  const itemId = await seedItem({ unit: 'NAR' });
  const tracked = await units().setTrackingDimensions(request(), {
    commandId: uuidv7(),
    itemId,
    lotTracked: false,
    expiryRequired: false,
    handlingUnitTracked,
  });
  return { itemId, tracking: tracked.data };
}

/** Receives 10 over HTTP, into a box (maybe on a pallet) or loose; returns the key. */
async function receive(
  itemId: string,
  placeId: string,
  box: { code: string; parent?: Parent } | null,
): Promise<string> {
  const received = await movements().receiveStock(request(), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: null,
    lines: [
      {
        itemId,
        variantId: null,
        quantity: nar('10'),
        toLocationId: placeId,
        ...(box === null
          ? {}
          : {
              handlingUnit: { code: box.code, typeKey: 'type_box', parent: box.parent ?? null },
            }),
      },
    ],
  });
  const [line] = received.data.lines;
  if (line === undefined) {
    throw new Error(`The receipt for ${box?.code ?? 'loose stock'} returned no line.`);
  }
  return line.toStockKeyId;
}

const unitsMove = (handlingUnitId: string, toLocationId: string) => ({
  commandId: uuidv7(),
  businessDate: DAY,
  lines: [{ handlingUnitId, toLocationId }],
});

describe('handling-unit http', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T22 TC1 sets tracking, measures, packs, unpacks, puts away, nests and transfers over HTTP', async () => {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    const { itemId, tracking } = await trackedItem();
    expect(trackingDimensionsResultSchema.parse(tracking).handlingUnitTracked).toBe(true);
    const firstKey = await receive(itemId, dock, { code: 'B1', parent: pallet('P1') });
    await receive(itemId, dock, { code: 'B2' });
    const first = await storedUnit('B1');
    const second = await storedUnit('B2');

    const measured = await units().recordAttributes(request(), {
      commandId: uuidv7(),
      target: { kind: 'handling_unit', id: first.id },
      reasonCode: 'remeasure',
      attributes: [{ code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' }],
    });
    expect(recordAttributesResultSchema.parse(measured.data).attributeValueIds).toHaveLength(1);

    const packed = await units().pack(request(), {
      commandId: uuidv7(),
      businessDate: DAY,
      handlingUnit: { kind: 'existing', handlingUnitId: second.id },
      lines: [{ stockKeyId: firstKey, quantity: nar('4') }],
    });
    const [packedLine] = packResultSchema.parse(packed.data).lines;
    if (packedLine === undefined) {
      throw new Error('The pack returned no line.');
    }
    const packedKey = packedLine.toStockKeyId;

    const unpacked = await units().unpack(request(), {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [{ stockKeyId: packedKey, quantity: nar('1') }],
    });
    expect(placeResultSchema.parse(unpacked.data).lines).toHaveLength(1);

    const palletRow = await storedUnit('P1');
    for (const unitId of [second.id, palletRow.id]) {
      const putAway = await units().putAwayUnits(request(), unitsMove(unitId, bay));
      expect(moveHandlingUnitsResultSchema.parse(putAway.data).lines.length).toBeGreaterThan(0);
    }

    const nested = await units().nest(request(), {
      commandId: uuidv7(),
      handlingUnitId: second.id,
      parentHandlingUnitId: palletRow.id,
    });
    expect(nestHandlingUnitResultSchema.parse(nested.data).parentHandlingUnitId).toBe(palletRow.id);

    const transferred = await units().transferUnits(request(), unitsMove(palletRow.id, rack));
    const movedUnits = moveHandlingUnitsResultSchema
      .parse(transferred.data)
      .lines.map((line) => line.handlingUnitId);
    expect(movedUnits).toEqual(expect.arrayContaining([first.id, second.id]));
  });

  /** A box at the dock on a pallet, a box in storage, and loose stock of an untracked item. */
  async function refusalSetup() {
    const dock = await seedLocation('receiving');
    const bay = await seedLocation('storage');
    const { itemId } = await trackedItem();
    const dockKey = await receive(itemId, dock, { code: 'B1', parent: pallet('P1') });
    await receive(itemId, dock, { code: 'B2' });
    const { itemId: looseItem } = await trackedItem(false);
    const looseKey = await receive(looseItem, dock, null);
    await units().putAwayUnits(request(), unitsMove((await storedUnit('B2')).id, bay));
    return {
      bay,
      dockKey,
      looseKey,
      onPallet: (await storedUnit('B1')).id,
      inStorage: (await storedUnit('B2')).id,
      palletId: (await storedUnit('P1')).id,
    };
  }

  type Setup = Awaited<ReturnType<typeof refusalSetup>>;

  it.each([
    {
      code: handlingUnitErrors.nestingNotAllowed.code,
      field: 'parentHandlingUnitId',
      send: (setup: Setup) =>
        units().nest(request(), {
          commandId: uuidv7(),
          handlingUnitId: setup.onPallet,
          parentHandlingUnitId: setup.inStorage,
        }),
    },
    {
      code: handlingUnitErrors.notHere.code,
      field: 'parentHandlingUnitId',
      send: (setup: Setup) =>
        units().nest(request(), {
          commandId: uuidv7(),
          handlingUnitId: setup.inStorage,
          parentHandlingUnitId: setup.palletId,
        }),
    },
    {
      code: handlingUnitErrors.moveRequired.code,
      field: 'lines.0.stockKeyId',
      send: (setup: Setup) =>
        movements().putAway(request(), {
          commandId: uuidv7(),
          businessDate: DAY,
          lines: [{ stockKeyId: setup.dockKey, quantity: nar('10'), toLocationId: setup.bay }],
        }),
    },
    {
      code: trackingErrors.handlingUnitNotTracked.code,
      field: 'lines.0.stockKeyId',
      send: (setup: Setup) =>
        units().pack(request(), {
          commandId: uuidv7(),
          businessDate: DAY,
          handlingUnit: { kind: 'existing', handlingUnitId: setup.onPallet },
          lines: [{ stockKeyId: setup.looseKey, quantity: nar('1') }],
        }),
    },
    {
      code: trackingErrors.attributeValueInvalid.code,
      field: 'attributes.0',
      send: (setup: Setup) =>
        units().recordAttributes(request(), {
          commandId: uuidv7(),
          target: { kind: 'handling_unit', id: setup.onPallet },
          reasonCode: 'remeasure',
          attributes: [{ code: 'attr_len', value: 'long', unit: 'MTR', source: 'measured' }],
        }),
    },
  ])('INV-M2-T22 TC2 answers $code as 422 at $field', async ({ code, field, send }) => {
    const setup = await refusalSetup();

    const refused = await send(setup).then(
      () => null,
      (error: unknown) => error,
    );

    if (!(refused instanceof WriteError)) {
      throw new Error(`Expected a refusal with ${code}, got ${String(refused)}.`);
    }
    const mapped = httpWriteFailure(refused);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(code);
    expect(mapped.body.fields?.[0]?.field).toBe(field);
  });

  it('INV-M2-T22 TC3 refuses a nest without the nest permission, nothing stored', async () => {
    const dock = await seedLocation('receiving');
    const { itemId } = await trackedItem();
    await receive(itemId, dock, { code: 'B1' });
    await receive(itemId, dock, { code: 'B2', parent: pallet('P1') });
    const box = await storedUnit('B1');
    const auditsBefore = await auditRows();
    const withoutNest = inventoryHttpRequestWithPermissions(
      branchId(),
      new Set(['inventory.receipt.save', 'inventory.put-away.save']),
    );

    await expect(
      units().nest(withoutNest, {
        commandId: uuidv7(),
        handlingUnitId: box.id,
        parentHandlingUnitId: (await storedUnit('P1')).id,
      }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
    expect(await storedUnit('B1')).toMatchObject({
      parentHandlingUnitId: null,
      version: box.version,
    });
    expect(await auditRows()).toBe(auditsBefore);
  });
});
