import { inventoryCommandLimits, lotInputsSchema, type LotInputs } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import {
  openingBalanceCommand,
  productionReportCommand,
  readLotInputs,
  reverseDocumentMovementCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, nar, unitItem, unitPorts } from './handling-unit-fixtures';
import { inventoryHttpController, inventoryHttpRequest } from './inventory-http-fixture';
import {
  branchId,
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';
import { lotIdByCode } from './lot-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

type Branch = 0 | 1;

const ORDER = { type: 'job', id: '0199b2a0-7c31-7abc-8def-0000000000aa', code: 'JOB-1' };
const TYPED_ORDER = { type: 'job', id: null, code: 'JOB-1' };

const readerOf = (user = clerk()) => stockReaderOf(database, user);

async function lotItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

interface StockLine {
  readonly itemId: string;
  readonly lotCode?: string;
  readonly unitCode?: string;
}

function trackedBy({ lotCode, unitCode }: StockLine) {
  return {
    ...(lotCode === undefined ? {} : { lot: { code: lotCode } }),
    ...(unitCode === undefined ? {} : { handlingUnit: { code: unitCode, typeKey: 'type_box' } }),
  };
}

/** Puts 10 of each line at a new production place and returns the stock keys, in line order. */
async function stockOnFloor(lines: readonly StockLine[], branch: Branch = 0): Promise<string[]> {
  const toLocationId = await seedLocation('production', branch);
  const { data: opened } = await runCommand(
    openingBalanceCommand({ branchId: branchId(branch), ports: unitPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: lines.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: nar('10'),
        toLocationId,
        ...trackedBy(line),
      })),
    },
  );
  return opened.lines.map((line) => line.toStockKeyId);
}

/** One production report; each named key loses `quantity`. Returns the keys it produced. */
async function report(input: {
  readonly sourceDocument?: object;
  readonly consumedKeys?: readonly string[];
  readonly quantity?: string;
  readonly produced?: readonly StockLine[];
  readonly branch?: Branch;
}) {
  const { sourceDocument = ORDER, consumedKeys = [], produced = [], branch = 0 } = input;
  const toLocationId = await seedLocation('production', branch);
  const { data: posted } = await runCommand(
    productionReportCommand({ branchId: branchId(branch), ports: unitPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument,
      consumed: consumedKeys.map((stockKeyId) => ({
        stockKeyId,
        quantity: nar(input.quantity ?? '1'),
      })),
      produced: produced.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: nar('10'),
        toLocationId,
        status: 'available',
        ...trackedBy(line),
      })),
    },
  );
  return posted;
}

async function reverse(movementId: string) {
  await runCommand(reverseDocumentMovementCommand({ branchId: branchId(), ports: unitPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    movementId,
    sourceDocument: ORDER,
    reasonCode: 'wrong_lot',
  });
}

async function inputsOf(lotCode: string, reader = readerOf()): Promise<LotInputs> {
  const found = await readLotInputs(reader, await lotIdByCode(database, lotCode));
  if (found === null) {
    throw new Error(`expected the inputs of lot ${lotCode}`);
  }
  return found;
}

/** Level and lot code of each input, as one word each. */
const levelsAndLots = ({ inputs }: LotInputs) =>
  inputs.map((input) => `${input.level} ${input.lot?.code ?? 'no lot'}`);

/** Makes lot B-1 from `exact` lots in its own report and `more` lots in a second report of the order. */
async function makeLotFrom(exact: number, more: number) {
  const rawId = await lotItem();
  const madeId = await lotItem();
  const lots = Array.from({ length: exact + more }, (_, index) => ({
    itemId: rawId,
    lotCode: `R-${index + 1}`,
  }));
  const firstKeys = await stockOnFloor(lots.slice(0, exact));
  const moreKeys = await stockOnFloor(lots.slice(exact));
  await report({ consumedKeys: firstKeys, produced: [{ itemId: madeId, lotCode: 'B-1' }] });
  await report({ consumedKeys: moreKeys });
}

describe('lot inputs', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1425 TC1 lists what the report that made the lot consumed, with its quantities', async () => {
    const rawId = await lotItem();
    const boxedId = await unitItem(true);
    const madeId = await lotItem();
    const [first = '', second = ''] = await stockOnFloor([
      { itemId: rawId, lotCode: 'R-1' },
      { itemId: boxedId, lotCode: 'R-2', unitCode: 'BOX-1' },
    ]);
    const made = await report({
      consumedKeys: [first, second],
      quantity: '2',
      produced: [{ itemId: madeId, lotCode: 'B-1' }],
    });

    const found = await inputsOf('B-1');

    expect(lotInputsSchema.parse(found)).toEqual(found);
    expect(found.lot).toMatchObject({ code: 'B-1', item: { id: madeId } });
    expect(found.truncated).toBe(false);
    const shared = { level: 'by_report', movementId: made.movementId, sourceDocument: ORDER };
    expect(found.inputs).toMatchObject([
      {
        ...shared,
        item: { id: rawId },
        lot: { code: 'R-1' },
        handlingUnit: null,
        quantity: { value: '2', unit: 'NAR' },
      },
      { ...shared, item: { id: boxedId }, lot: { code: 'R-2' }, handlingUnit: { code: 'BOX-1' } },
    ]);
  });

  it.each([
    ['its id', ORDER],
    ['its code when it has no id', TYPED_ORDER],
  ])(
    '#1425 TC2 lists what another report of the same document consumed, found by %s',
    async (_name, sourceDocument) => {
      const rawId = await lotItem();
      const looseId = await seedItem({ unit: 'NAR' });
      const madeId = await lotItem();
      const consumedKeys = await stockOnFloor([
        { itemId: rawId, lotCode: 'R-1' },
        { itemId: looseId },
      ]);
      const [otherKey = ''] = await stockOnFloor([{ itemId: rawId, lotCode: 'R-9' }]);
      await report({ sourceDocument, consumedKeys });
      await report({
        sourceDocument: { ...sourceDocument, id: uuidv7() },
        consumedKeys: [otherKey],
      });
      await report({ sourceDocument, produced: [{ itemId: madeId, lotCode: 'B-1' }] });

      expect(levelsAndLots(await inputsOf('B-1'))).toEqual([
        'by_source_document R-1',
        'by_source_document no lot',
      ]);
    },
  );

  it('#1425 TC2 keeps apart two branches that typed the same document code', async () => {
    const rawId = await lotItem();
    const madeId = await lotItem();
    const sourceDocument = TYPED_ORDER;
    const homeKeys = await stockOnFloor([{ itemId: rawId, lotCode: 'R-1' }]);
    const elsewhereKeys = await stockOnFloor([{ itemId: rawId, lotCode: 'R-2' }], 1);
    await report({ sourceDocument, consumedKeys: homeKeys });
    await report({ sourceDocument, consumedKeys: elsewhereKeys, branch: 1 });
    await report({ sourceDocument, produced: [{ itemId: madeId, lotCode: 'B-1' }] });

    expect(levelsAndLots(await inputsOf('B-1'))).toEqual(['by_source_document R-1']);
  });

  it('#1425 TC2 does not list the lot itself when its order goes on to pack it', async () => {
    const rawId = await lotItem();
    const bulkId = await lotItem();
    const packedId = await lotItem();
    const rawKeys = await stockOnFloor([{ itemId: rawId, lotCode: 'R-1' }]);
    const { produced } = await report({
      consumedKeys: rawKeys,
      produced: [{ itemId: bulkId, lotCode: 'BULK-1' }],
    });
    await report({
      consumedKeys: produced.map((line) => line.toStockKeyId),
      produced: [{ itemId: packedId, lotCode: 'PACK-1' }],
    });

    expect(levelsAndLots(await inputsOf('BULK-1'))).toEqual(['by_report R-1']);
    expect(levelsAndLots(await inputsOf('PACK-1'))).toEqual([
      'by_report BULK-1',
      'by_source_document R-1',
    ]);
  });

  describe('after a report was reversed', () => {
    async function rawLots(...lotCodes: string[]) {
      const itemId = await lotItem();
      return stockOnFloor(lotCodes.map((lotCode) => ({ itemId, lotCode })));
    }

    it('#1640 TC1 lists nothing for a lot whose only report was reversed', async () => {
      const consumedKeys = await rawLots('R-1');
      const produced = [{ itemId: await lotItem(), lotCode: 'B-1' }];
      const { movementId } = await report({ consumedKeys, produced });
      await reverse(movementId);

      expect(levelsAndLots(await inputsOf('B-1'))).toEqual([]);
    });

    it('#1640 TC2 lists only the inputs of the report that still stands', async () => {
      const [wrongKey = '', rightKey = ''] = await rawLots('R-1', 'R-2');
      const produced = [{ itemId: await lotItem(), lotCode: 'B-1' }];
      const { movementId } = await report({ consumedKeys: [wrongKey], produced });
      await report({ consumedKeys: [rightKey], produced });
      await reverse(movementId);

      expect(levelsAndLots(await inputsOf('B-1'))).toEqual(['by_report R-2']);
    });

    it('#1640 TC3 leaves out a reversed report of the same source document', async () => {
      const [ownKey = '', otherKey = ''] = await rawLots('R-1', 'R-2');
      const produced = [{ itemId: await lotItem(), lotCode: 'B-1' }];
      await report({ consumedKeys: [ownKey], produced });
      const { movementId } = await report({ consumedKeys: [otherKey] });
      await reverse(movementId);

      expect(levelsAndLots(await inputsOf('B-1'))).toEqual(['by_report R-1']);
    });
  });

  it('#1425 TC3 a lot that no report made has no inputs, also after a report consumed it', async () => {
    const rawId = await lotItem();
    const consumedKeys = await stockOnFloor([
      { itemId: rawId, lotCode: 'R-1' },
      { itemId: rawId, lotCode: 'R-2' },
    ]);
    await report({ consumedKeys });

    expect(await inputsOf('R-1')).toMatchObject({ inputs: [], truncated: false });
  });

  it('#1425 TC4 500 inputs take the same statements as 5', async () => {
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsFor = async (exact: number, more: number) => {
        await database.reset();
        unitCodeOf.clear();
        await makeLotFrom(exact, more);
        const lotId = await lotIdByCode(database, 'B-1');
        await readLotInputs(counting.reader, lotId);
        const before = counting.statements();
        const found = await readLotInputs(counting.reader, lotId);
        expect(found?.inputs).toHaveLength(exact + more);
        return counting.statements() - before;
      };

      const few = await statementsFor(3, 2);
      const many = await statementsFor(300, 200);

      expect(many).toBe(few);
    } finally {
      await counting.end();
    }
  });

  it('#1425 TC5 a lot of another tenant is not found', async () => {
    const itemId = await lotItem();
    await stockOnFloor([{ itemId, lotCode: 'R-1' }]);
    const lotId = await lotIdByCode(database, 'R-1');
    const otherTenant = database.fixture.tenants[1];
    if (otherTenant === undefined) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await readLotInputs(readerOf(otherTenant.users.corporate), lotId)).toBeNull();
    expect(
      await readLotInputs(readerOf(homeTenant(database).users.corporate), lotId),
    ).not.toBeNull();
  });

  it('#1425 TC5 the route answers 404 for an unknown lot id and a malformed id', async () => {
    const itemId = await lotItem();
    await stockOnFloor([{ itemId, lotCode: 'R-1' }]);
    const lotId = await lotIdByCode(database, 'R-1');
    const controller = inventoryHttpController(database);
    const request = inventoryHttpRequest(branchId());
    expect((await controller.lotInputs(request, lotId)).data.lot.code).toBe('R-1');
    for (const absentId of [uuidv7(), 'not-a-uuid']) {
      await expect(controller.lotInputs(request, absentId)).rejects.toMatchObject({ status: 404 });
    }
  });

  it('#1425 TC5 a caller sees only what their own branches consumed', async () => {
    const rawId = await lotItem();
    const madeId = await lotItem();
    const consumedKeys = await stockOnFloor([{ itemId: rawId, lotCode: 'R-1' }], 1);
    await report({ consumedKeys, produced: [{ itemId: madeId, lotCode: 'B-1' }], branch: 1 });

    const homeOnly = readerOf(tenantBranchUser(homeTenant(database), 0));

    expect((await inputsOf('B-1', homeOnly)).inputs).toEqual([]);
    expect(levelsAndLots(await inputsOf('B-1'))).toEqual(['by_report R-1']);
  });

  it('#1425 TC6 cuts more inputs than the limit, exact ones first, and says so', async () => {
    const exact = 300;
    await makeLotFrom(exact, inventoryCommandLimits.linesMax - exact + 1);

    const found = await inputsOf('B-1');

    expect(found.truncated).toBe(true);
    expect(found.inputs).toHaveLength(inventoryCommandLimits.linesMax);
    expect(found.inputs.filter((input) => input.level === 'by_report')).toHaveLength(exact);
  });
});
