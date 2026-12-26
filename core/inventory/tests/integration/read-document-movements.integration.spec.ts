import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { addDecimal } from '@loomtiq/decimal';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import {
  openingBalanceCommand,
  productionReportCommand,
  readDocumentMovements,
  receiveStockCommand,
  reverseDocumentMovementCommand,
  setTrackingDimensionsCommand,
  transferCommand,
  type DocumentMovement,
} from '../../index';
import { movement, movementLine } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, nar } from './handling-unit-fixtures';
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
import { lotIdByCode } from './lot-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const DOCUMENT = { type: 'doc_a', id: '0199b2a0-7c31-7abc-8def-0000000000aa', code: 'DOC-1' };
const OTHER_DOCUMENT = { ...DOCUMENT, id: '0199b2a0-7c31-7abc-8def-0000000000bb', code: 'DOC-2' };

async function lotItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

/** 2000 of a new lot-tracked item at a new production place. */
async function materialOnFloor(lotCode: string) {
  const itemId = await lotItem();
  const placeId = await seedLocation('production');
  const { data: opened } = await runCommand(
    openingBalanceCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: nar('2000'),
          toLocationId: placeId,
          lot: { code: lotCode },
        },
      ],
    },
  );
  return { itemId, placeId, stockKeyId: opened.lines[0]?.toStockKeyId ?? '' };
}

type Material = Awaited<ReturnType<typeof materialOnFloor>>;

const reportCommand = () => productionReportCommand({ branchId: branchId(), ports });

function reportBody(material: Material, quantity: string, sourceDocument: object = DOCUMENT) {
  return {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument,
    consumed: [{ stockKeyId: material.stockKeyId, quantity: nar(quantity) }],
    produced: [],
  };
}

function readAs(user: SeededUser, document = DOCUMENT): Promise<DocumentMovement[]> {
  const { db, auth, resolver } = stockReaderOf(database, user);
  return withScopedTransaction(db, auth, resolver, (tx) =>
    readDocumentMovements(tx, ports, document),
  );
}

const idsOf = (movements: readonly DocumentMovement[]) =>
  movements.map(({ movementId }) => movementId);

describe('movements of a source document', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1478 TC1, #1890 TC2 shows what a report against the document consumed and produced', async () => {
    const material = await materialOnFloor('R-1');
    const madeId = await lotItem();
    const { data: reported } = await runCommand(reportCommand(), {
      ...reportBody(material, '4'),
      produced: [
        {
          itemId: madeId,
          variantId: null,
          quantity: nar('3'),
          toLocationId: material.placeId,
          status: 'available',
          lot: { code: 'B-1' },
        },
      ],
    });

    const [found, ...others] = await readAs(clerk());

    expect(others).toEqual([]);
    expect(found).toMatchObject({
      movementId: reported.movementId,
      movementType: 'production',
      businessDate: DAY,
      reversalOf: null,
      lines: [
        {
          effect: 'consumed',
          item: { id: material.itemId },
          stockKeyId: material.stockKeyId,
          lotId: await lotIdByCode(database, 'R-1'),
          quantity: nar('4'),
          baseQuantity: nar('4'),
        },
        {
          effect: 'produced',
          item: { id: madeId },
          stockKeyId: reported.produced[0]?.toStockKeyId,
          lotId: await lotIdByCode(database, 'B-1'),
          quantity: nar('3'),
          baseQuantity: nar('3'),
        },
      ],
    });
  });

  it('#1478 TC1 shows a move between two places as neither consumed nor produced', async () => {
    const material = await materialOnFloor('R-1');
    await runCommand(transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: DOCUMENT,
      lines: [
        {
          stockKeyId: material.stockKeyId,
          quantity: nar('1'),
          toLocationId: await seedLocation('production'),
        },
      ],
    });

    const [moved] = await readAs(clerk());

    expect(moved?.lines).toMatchObject([{ effect: 'other', stockKeyId: material.stockKeyId }]);
  });

  it('#1478 TC1 names the key that gained the stock of a receipt', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const { data: received } = await runCommand(
      receiveStockCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        sourceDocument: DOCUMENT,
        lines: [
          {
            itemId,
            variantId: null,
            quantity: nar('5'),
            toLocationId: await seedLocation('receiving'),
          },
        ],
      },
    );

    const [receipt] = await readAs(clerk());

    expect(receipt?.lines).toMatchObject([
      { effect: 'other', stockKeyId: received.lines[0]?.toStockKeyId },
    ]);
  });

  it('#1478 TC2 leaves out a movement in a branch the caller may not see', async () => {
    const material = await materialOnFloor('R-1');
    await runCommand(reportCommand(), reportBody(material, '1'));

    expect(await readAs(tenantBranchUser(homeTenant(database), 1))).toEqual([]);
  });

  it('#1478 TC2 leaves out the movements of another document and of another tenant', async () => {
    const material = await materialOnFloor('R-1');
    const { data: own } = await runCommand(reportCommand(), reportBody(material, '1'));
    await runCommand(reportCommand(), reportBody(material, '1', OTHER_DOCUMENT));
    await runCommand(reportCommand(), reportBody(material, '1', { ...DOCUMENT, type: 'doc_b' }));
    const awayTenant = database.fixture.tenants[1];
    if (awayTenant === undefined) {
      throw new Error('The fixture needs a second tenant.');
    }

    expect(idsOf(await readAs(clerk()))).toEqual([own.movementId]);
    expect(await readAs(awayTenant.users.corporate)).toEqual([]);
  });

  it('#1478 TC3 shows a reversed movement and then its reversal', async () => {
    const material = await materialOnFloor('R-1');
    const { data: reported } = await runCommand(reportCommand(), reportBody(material, '4'));
    const { data: reversed } = await runCommand(
      reverseDocumentMovementCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        movementId: reported.movementId,
        sourceDocument: DOCUMENT,
        reasonCode: 'wrong_weight',
      },
    );

    const consumedLine = {
      effect: 'consumed',
      stockKeyId: material.stockKeyId,
      quantity: nar('4'),
    };
    expect(await readAs(clerk())).toMatchObject([
      { movementId: reported.movementId, reversalOf: null, lines: [consumedLine] },
      {
        movementId: reversed.movementId,
        movementType: 'reversal',
        reversalOf: reported.movementId,
        lines: [consumedLine],
      },
    ]);
  });

  it('#1478 TC4 sees a movement posted earlier in the same transaction', async () => {
    const material = await materialOnFloor('R-1');
    let readInside: DocumentMovement[] = [];
    const command = reportCommand();

    const { data: reported } = await runCommand(
      {
        ...command,
        handle: async (session) => {
          const handled = await command.handle(session);
          readInside = await readDocumentMovements(session.tx, ports, DOCUMENT);
          return handled;
        },
      },
      reportBody(material, '1'),
    );

    expect(idsOf(readInside)).toEqual([reported.movementId]);
  });

  it('#1478 TC5 takes as many statements for many movements as for one', async () => {
    const material = await materialOnFloor('R-1');
    const counting = countingReaderOf(database, clerk());
    const { db, auth, resolver } = counting.reader;
    const read = () =>
      withScopedTransaction(db, auth, resolver, (tx) => readDocumentMovements(tx, ports, DOCUMENT));
    const statementsToRead = async (movementCount: number) => {
      const before = counting.statements();
      expect(await read()).toHaveLength(movementCount);
      return counting.statements() - before;
    };
    try {
      await runCommand(reportCommand(), reportBody(material, '1'));
      await read();
      const forOne = await statementsToRead(1);
      await runCommand(reportCommand(), reportBody(material, '1'));
      await runCommand(reportCommand(), reportBody(material, '1'));

      expect(await statementsToRead(3)).toBe(forOne);
    } finally {
      await counting.end();
    }
  });

  describe('of an order with many lines', () => {
    /** One report that consumes 1 of the material on each of so many lines. */
    async function consumeOnLines(material: Material, lineCount: number) {
      const line = { stockKeyId: material.stockKeyId, quantity: nar('1') };
      const { data: reported } = await runCommand(reportCommand(), {
        ...reportBody(material, '1'),
        consumed: Array.from({ length: lineCount }, () => line),
      });
      return reported.movementId;
    }

    const linesOf = (movements: readonly DocumentMovement[]) =>
      movements.flatMap(({ lines }) => lines);

    const totalOf = (movements: readonly DocumentMovement[], effect: string) =>
      linesOf(movements)
        .filter((line) => line.effect === effect)
        .reduce((total, { baseQuantity }) => addDecimal(total, baseQuantity.value), '0');

    it('#1890 TC1 reads 1,200 lines whole, oldest first, with exact totals', async () => {
      const material = await materialOnFloor('R-1');
      const madeId = await lotItem();
      const posted = [
        await consumeOnLines(material, 500),
        await consumeOnLines(material, 499),
        await consumeOnLines(material, 200),
      ];
      const { data: packed } = await runCommand(reportCommand(), {
        ...reportBody(material, '1'),
        consumed: [],
        produced: [
          {
            itemId: madeId,
            variantId: null,
            quantity: nar('7'),
            toLocationId: material.placeId,
            status: 'available',
            lot: { code: 'B-1' },
          },
        ],
      });

      const movements = await readAs(clerk());

      expect(idsOf(movements)).toEqual([...posted, packed.movementId]);
      expect(movements.map(({ lines }) => lines.length)).toEqual([500, 499, 200, 1]);
      expect(totalOf(movements, 'consumed')).toBe('1199');
      expect(totalOf(movements, 'produced')).toBe('7');
    });

    it('#1890 TC3 misses and repeats no line at 500 lines and at 501', async () => {
      const material = await materialOnFloor('R-1');
      await consumeOnLines(material, 500);
      const oneBatch = linesOf(await readAs(clerk()));
      await consumeOnLines(material, 1);
      const oneLineMore = linesOf(await readAs(clerk()));

      expect(new Set(oneBatch.map(({ lineId }) => lineId)).size).toBe(500);
      expect(oneBatch).toHaveLength(500);
      expect(new Set(oneLineMore.map(({ lineId }) => lineId)).size).toBe(501);
      expect(oneLineMore).toHaveLength(501);
    });

    it('#1890 TC3 misses and repeats no movement at 501 movements', async () => {
      const material = await materialOnFloor('R-1');
      const firstId = await consumeOnLines(material, 1);
      await asUser(database, clerk(), async (tx) => {
        const [first] = await tx.select().from(movement).where(eq(movement.id, firstId));
        const [line] = await tx
          .select()
          .from(movementLine)
          .where(eq(movementLine.movementId, firstId));
        if (first === undefined || line === undefined) {
          throw new Error(`Movement ${firstId} was not stored with its line.`);
        }
        const copyIds = Array.from({ length: 500 }, () => uuidv7());
        await tx
          .insert(movement)
          .values(copyIds.map((id) => ({ ...first, id, commandId: uuidv7() })));
        await tx
          .insert(movementLine)
          .values(copyIds.map((movementId) => ({ ...line, id: uuidv7(), movementId })));
      });

      const movements = await readAs(clerk());

      expect(new Set(idsOf(movements)).size).toBe(501);
      expect(movements.every(({ lines }) => lines.length === 1)).toBe(true);
    });

    it('#1890 TC4 sends more statements for another batch, not for another line', async () => {
      const material = await materialOnFloor('R-1');
      const counting = countingReaderOf(database, clerk());
      const { db, auth, resolver } = counting.reader;
      const statementsToRead = async () => {
        const before = counting.statements();
        await withScopedTransaction(db, auth, resolver, (tx) =>
          readDocumentMovements(tx, ports, DOCUMENT),
        );
        return counting.statements() - before;
      };
      try {
        await consumeOnLines(material, 1);
        const forOneLine = await statementsToRead();
        await consumeOnLines(material, 499);
        expect(await statementsToRead()).toBe(forOneLine);

        await consumeOnLines(material, 1);
        const forTwoBatches = await statementsToRead();
        const forOneMoreBatch = forTwoBatches - forOneLine;
        await consumeOnLines(material, 499);
        expect(await statementsToRead()).toBe(forTwoBatches);

        await consumeOnLines(material, 200);
        expect(await statementsToRead()).toBe(forTwoBatches + forOneMoreBatch);
      } finally {
        await counting.end();
      }
    });
  });
});
