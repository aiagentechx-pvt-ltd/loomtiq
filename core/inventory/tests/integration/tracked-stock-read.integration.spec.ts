import { eq } from 'drizzle-orm';
import type { StockLine } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  receiveStockCommand,
  recordAttributesCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { readStock } from '../../application/read-stock';
import { attributeDefinitionsPackSchema, handlingUnitTypesPackSchema } from '../../domain';
import { itemVariantCopy } from '../../infra/schema';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.tracking-policy.save',
  'inventory.attribute.save',
]);
const BUSINESS_DATE = '2026-12-21';
const REASON = 'remeasure';
const FULL_PAGE = 50;
const SMALL_PAGE = 5;

const trackedPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: attributeDefinitionsPackSchema.parse({
      attributes: [
        {
          code: 'attr_grade',
          messageKey: 'pack.attr_grade',
          appliesTo: ['lot'],
          valueType: 'text',
          sources: ['supplier'],
        },
        {
          code: 'attr_shade',
          messageKey: 'pack.attr_shade',
          appliesTo: ['lot'],
          valueType: 'text',
          sources: ['supplier', 'measured'],
        },
        {
          code: 'attr_len',
          messageKey: 'pack.attr_len',
          appliesTo: ['handling_unit'],
          valueType: 'decimal',
          unitCode: 'MTR',
          sources: ['supplier', 'measured'],
        },
      ],
    }).attributes,
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_roll',
          messageKey: 'pack.roll',
          maxContentKeys: 1,
          attributes: ['attr_len'],
        },
      ],
    }).types,
  }),
};

async function trackedItem(): Promise<string> {
  const itemId = await seedItem({ unit: 'NAR' });
  await runCommand(
    setTrackingDimensionsCommand,
    {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: true,
    },
    GRANTED,
  );
  return itemId;
}

function rollLine(input: {
  itemId: string;
  locationId: string;
  lotCode: string;
  unitCode: string;
}) {
  return {
    itemId: input.itemId,
    variantId: null,
    quantity: { value: '10', unit: 'NAR' },
    toLocationId: input.locationId,
    lot: {
      code: input.lotCode,
      attributes: [
        { code: 'attr_grade', value: 'A', source: 'supplier' },
        { code: 'attr_shade', value: 'red', source: 'supplier' },
      ],
    },
    handlingUnit: {
      code: input.unitCode,
      typeKey: 'type_roll',
      attributes: [{ code: 'attr_len', value: '100', unit: 'MTR', source: 'supplier' }],
    },
  };
}

function receive(lines: unknown[]) {
  return runCommand(
    receiveStockCommand({ branchId: branchId(), ports: trackedPorts }),
    { commandId: uuidv7(), businessDate: BUSINESS_DATE, sourceDocument: null, lines },
    GRANTED,
  );
}

function record(target: { kind: string; id: string }, attributes: unknown[]) {
  return runCommand(
    recordAttributesCommand({ branchId: branchId(), ports: trackedPorts }),
    { commandId: uuidv7(), target, reasonCode: REASON, attributes },
    GRANTED,
  );
}

async function readLines(pageSize = FULL_PAGE): Promise<StockLine[]> {
  const page = await readStock(stockReaderOf(database, clerk()), stockReadPorts(), { pageSize });
  return page.rows;
}

async function onlyLine(): Promise<StockLine> {
  const [line, ...others] = await readLines();
  if (line === undefined || others.length > 0) {
    throw new Error('Expected exactly one stock line.');
  }
  return line;
}

function required<Value>(value: Value | null | undefined, what: string): Value {
  if (value === null || value === undefined) {
    throw new Error(`${what} was not on the stock line.`);
  }
  return value;
}

describe('stock lines show their lot, handling unit and variant', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-FA02 TC1 a line shows its lot with the latest measured value and its unit with type and attributes', async () => {
    const itemId = await trackedItem();
    const locationId = await seedLocation('storage');
    await receive([rollLine({ itemId, locationId, lotCode: 'L1', unitCode: 'R1' })]);
    const first = await onlyLine();
    const lotId = required(first.lot, 'The lot').id;
    const unitId = required(first.handlingUnit, 'The unit').id;
    await record({ kind: 'lot', id: lotId }, [
      { code: 'attr_shade', value: 'dark', source: 'measured' },
    ]);
    await record({ kind: 'handling_unit', id: unitId }, [
      { code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' },
    ]);

    const line = await onlyLine();

    expect(line.lot).toEqual({
      id: lotId,
      code: 'L1',
      attributes: [
        { code: 'attr_grade', value: 'A', source: 'supplier' },
        { code: 'attr_shade', value: 'dark', source: 'measured' },
      ],
    });
    expect(line.handlingUnit).toEqual({
      id: unitId,
      code: 'R1',
      typeKey: 'type_roll',
      attributes: [{ code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' }],
    });
  });

  it('INV-FA02 TC1 a line without a lot or a unit shows null for both', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const locationId = await seedLocation('storage');
    await runCommand(
      receiveStockCommand({ branchId: branchId(), ports: trackedPorts }),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: null,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: { value: '3', unit: 'NAR' },
            toLocationId: locationId,
          },
        ],
      },
      GRANTED,
    );

    const line = await onlyLine();

    expect(line.lot).toBeNull();
    expect(line.handlingUnit).toBeNull();
  });

  it('INV-FA02 TC2 a line with a variant shows its code and label', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const locationId = await seedLocation('storage');
    const [variant] = await asUser(database, clerk(), (tx) =>
      tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.itemId, itemId)),
    );
    const variantId = required(variant, 'The variant').id;
    await runCommand(
      receiveStockCommand({ branchId: branchId(), ports: trackedPorts }),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: null,
        lines: [
          { itemId, variantId, quantity: { value: '3', unit: 'NAR' }, toLocationId: locationId },
        ],
      },
      GRANTED,
    );

    const line = await onlyLine();

    expect(line.variant).toEqual({ id: variantId, code: variant?.code, label: variant?.label });
  });

  it('INV-FA02 TC3 a page of 50 tracked lines costs the statements of a page of 5', async () => {
    const itemId = await trackedItem();
    const locationId = await seedLocation('storage');
    const lines = Array.from({ length: FULL_PAGE }, (_, index) =>
      rollLine({ itemId, locationId, lotCode: `L${index}`, unitCode: `R${index}` }),
    );
    await receive(lines);
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (pageSize: number) => {
        const before = counting.statements();
        const page = await readStock(counting.reader, stockReadPorts(), { pageSize });
        expect(page.rows).toHaveLength(pageSize);
        return counting.statements() - before;
      };
      await statementsOf(SMALL_PAGE);
      const small = await statementsOf(SMALL_PAGE);
      const large = await statementsOf(FULL_PAGE);
      expect(large).toBe(small);
    } finally {
      await counting.end();
    }
  });

  it('INV-FA02 TC4 an attribute recorded twice shows only the newer value', async () => {
    const itemId = await trackedItem();
    const locationId = await seedLocation('storage');
    await receive([rollLine({ itemId, locationId, lotCode: 'L1', unitCode: 'R1' })]);
    const unitId = required((await onlyLine()).handlingUnit, 'The unit').id;
    await record({ kind: 'handling_unit', id: unitId }, [
      { code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' },
    ]);
    await record({ kind: 'handling_unit', id: unitId }, [
      { code: 'attr_len', value: '97.25', unit: 'MTR', source: 'measured' },
    ]);

    const unit = required((await onlyLine()).handlingUnit, 'The unit');

    expect(unit.attributes).toEqual([
      { code: 'attr_len', value: '97.25', unit: 'MTR', source: 'measured' },
    ]);
  });

  it('INV-FA02 TC1 a later supplier value does not hide the measured one (ADR-0028 D2)', async () => {
    const itemId = await trackedItem();
    const locationId = await seedLocation('storage');
    const line = rollLine({ itemId, locationId, lotCode: 'L1', unitCode: 'R1' });
    await receive([line]);
    const unitId = required((await onlyLine()).handlingUnit, 'The unit').id;
    await record({ kind: 'handling_unit', id: unitId }, [
      { code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' },
    ]);
    // The same lot and unit received again append the supplier's rows after the measured one.
    await receive([line]);

    const unit = required((await onlyLine()).handlingUnit, 'The unit');

    expect(unit.attributes).toEqual([
      { code: 'attr_len', value: '98.5', unit: 'MTR', source: 'measured' },
    ]);
  });
});
