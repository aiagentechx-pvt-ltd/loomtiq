import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import {
  describeDocumentMovements,
  openingBalanceCommand,
  productionReportCommand,
  readDocumentMovements,
  reverseDocumentMovementCommand,
  setTrackingDimensionsCommand,
  transferCommand,
  type DescribedMovement,
} from '../../index';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, factoryAt, nar, unitItem, unitPorts } from './handling-unit-fixtures';
import {
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';
import { lotIdByCode } from './lot-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const newDocument = () => {
  const id = uuidv7();
  return { type: 'doc_a', id, code: `DOC-${id.slice(-6)}` };
};
type Document = ReturnType<typeof newDocument>;

async function lotItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

/** 2000 of an item at a new production place, in a lot when one is named. */
async function materialOnFloor(itemId: string, lotCode?: string) {
  const placeId = await seedLocation('production');
  const { data: opened } = await runCommand(openingBalanceCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    lines: [
      {
        itemId,
        variantId: null,
        quantity: nar('2000'),
        toLocationId: placeId,
        ...(lotCode === undefined ? {} : { lot: { code: lotCode } }),
      },
    ],
  });
  return { itemId, placeId, stockKeyId: opened.lines[0]?.toStockKeyId ?? '' };
}

type Material = Awaited<ReturnType<typeof materialOnFloor>>;

function reportBody(sourceDocument: Document, material: Material, lineCount = 1) {
  const line = { stockKeyId: material.stockKeyId, quantity: nar('1') };
  return {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument,
    consumed: Array.from({ length: lineCount }, () => line),
    produced: [] as object[],
  };
}

async function report(body: ReturnType<typeof reportBody>) {
  const { data: posted } = await runCommand(productionReportCommand(factoryAt()), body);
  return posted.movementId;
}

const describedTo = (
  user: SeededUser,
  document: Document,
  from = database,
): Promise<DescribedMovement[]> =>
  asUser(from, user, (tx) => describeDocumentMovements(tx, unitPorts, document));

describe('the movements of a source document in full', () => {
  it('#1936 TC1 names the person, the document, the places, the lot and the handling unit', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await lotItem(), 'R-1');
    const madeId = await unitItem(true);
    const movementId = await report({
      ...reportBody(document, material),
      produced: [
        {
          itemId: madeId,
          variantId: null,
          quantity: nar('3'),
          toLocationId: material.placeId,
          status: 'available',
          lot: { code: 'B-1' },
          handlingUnit: { code: 'BOX-1', typeKey: 'type_box' },
        },
      ],
    });

    const [described, ...others] = await describedTo(clerk(), document);

    expect(others).toEqual([]);
    expect(described).toMatchObject({
      movementId,
      movementType: 'production',
      businessDate: DAY,
      postedBy: { id: clerk().id, name: clerk().email },
      reasonCode: null,
      sourceDocument: document,
      reversalOf: null,
      lineCount: 2,
      lines: [
        {
          item: { id: material.itemId },
          from: { locationId: material.placeId, status: 'available' },
          to: { code: 'consumption' },
          baseQuantity: nar('1'),
          lot: { id: await lotIdByCode(database, 'R-1'), code: 'R-1' },
          handlingUnit: null,
        },
        {
          item: { id: madeId },
          from: { code: 'production_output' },
          to: { locationId: material.placeId, status: 'available' },
          baseQuantity: nar('3'),
          lot: { id: await lotIdByCode(database, 'B-1'), code: 'B-1' },
          handlingUnit: { id: expect.any(String), code: 'BOX-1' },
        },
      ],
    });
  });

  it('#1936 TC1 describes the same lines and lots as the lighter read', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await lotItem(), 'R-2');
    await report(reportBody(document, material, 2));

    const described = await describedTo(clerk(), document);
    const light = await asUser(database, clerk(), (tx) =>
      readDocumentMovements(tx, unitPorts, document),
    );

    const lotsByLine = (lines: readonly { lineId: string; lotId: string | null }[]) =>
      lines.map(({ lineId, lotId }) => [lineId, lotId]);
    expect(
      lotsByLine(
        described.flatMap(({ lines }) =>
          lines.map(({ lineId, lot }) => ({ lineId, lotId: lot?.id ?? null })),
        ),
      ),
    ).toEqual(lotsByLine(light.flatMap(({ lines }) => lines)));
  });

  it('#1936 TC1 names both places and the lot of a move between them', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await lotItem(), 'R-7');
    const toLocationId = await seedLocation('production');
    await runCommand(transferCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: document,
      lines: [{ stockKeyId: material.stockKeyId, quantity: nar('1'), toLocationId }],
    });

    const [moved] = await describedTo(clerk(), document);

    expect(moved?.lines).toMatchObject([
      {
        from: { locationId: material.placeId },
        to: { locationId: toLocationId },
        lot: { code: 'R-7' },
        handlingUnit: null,
      },
    ]);
  });

  it('#1936 TC2 names no lot and no unit for stock that has none', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await seedItem({ unit: 'NAR' }));
    await report(reportBody(document, material));

    const [described] = await describedTo(clerk(), document);

    expect(described?.lines).toMatchObject([{ lot: null, handlingUnit: null }]);
  });

  it('#1936 TC3 shows a report and then its reversal with the reason', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await lotItem(), 'R-3');
    const movementId = await report(reportBody(document, material));
    const { data: reversed } = await runCommand(reverseDocumentMovementCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      movementId,
      sourceDocument: document,
      reasonCode: 'wrong_weight',
    });

    expect(await describedTo(clerk(), document)).toMatchObject([
      { movementId, reasonCode: null, reversalOf: null, lines: [{ lot: { code: 'R-3' } }] },
      {
        movementId: reversed.movementId,
        reasonCode: 'wrong_weight',
        reversalOf: movementId,
        lines: [{ lot: { code: 'R-3' } }],
      },
    ]);
  });

  it('#1936 TC4 leaves out the movements of a branch or a tenant the caller cannot see', async () => {
    const document = newDocument();
    await report(reportBody(document, await materialOnFloor(await seedItem({ unit: 'NAR' }))));
    const awayTenant = database.fixture.tenants[1];
    if (awayTenant === undefined) {
      throw new Error('The fixture needs a second tenant.');
    }

    expect(await describedTo(clerk(), document)).toHaveLength(1);
    expect(await describedTo(tenantBranchUser(homeTenant(database), 1), document)).toEqual([]);
    expect(await describedTo(awayTenant.users.corporate, document)).toEqual([]);
  });

  it('#1936 TC5 gives each of 501 lines once', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await seedItem({ unit: 'NAR' }));
    await report(reportBody(document, material, 500));
    await report(reportBody(document, material));

    const described = await describedTo(clerk(), document);

    expect(described.map(({ lineCount }) => lineCount)).toEqual([500, 1]);
    const lineIds = described.flatMap(({ lines }) => lines.map(({ lineId }) => lineId));
    expect(lineIds).toHaveLength(501);
    expect(new Set(lineIds).size).toBe(501);
  });

  it('#1936 TC6 sends as many statements for many lots and units as for one', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await lotItem(), 'R-6');
    const madeId = await unitItem(true);
    const counting = countingDatabase(database.appUrl, 1);
    const countedDatabase = { ...database, app: counting.db };
    const reportInto = (codes: readonly string[]) =>
      report({
        ...reportBody(document, material),
        produced: codes.map((code) => ({
          itemId: madeId,
          variantId: null,
          quantity: nar('1'),
          toLocationId: material.placeId,
          status: 'available',
          lot: { code: `LOT-${code}` },
          handlingUnit: { code: `UNIT-${code}`, typeKey: 'type_box' },
        })),
      });
    const statementsToDescribe = async () => {
      counting.reset();
      await describedTo(clerk(), document, countedDatabase);
      return counting.statements();
    };
    try {
      await reportInto(['1']);
      const forOne = await statementsToDescribe();
      await reportInto(['2', '3', '4']);

      expect(await statementsToDescribe()).toBe(forOne);
    } finally {
      await counting.end();
    }
  });

  it('#1936 TC7 sees a movement posted earlier in the same transaction', async () => {
    const document = newDocument();
    const material = await materialOnFloor(await seedItem({ unit: 'NAR' }));
    const command = productionReportCommand(factoryAt());
    let seen: DescribedMovement[] = [];

    const { data: posted } = await runCommand(
      {
        ...command,
        handle: async (session) => {
          const handled = await command.handle(session);
          seen = await describeDocumentMovements(session.tx, unitPorts, document);
          return handled;
        },
      },
      reportBody(document, material),
    );

    expect(seen.map(({ movementId }) => movementId)).toEqual([posted.movementId]);
  });
});
