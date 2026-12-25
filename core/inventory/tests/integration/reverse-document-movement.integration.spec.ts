import { eq } from 'drizzle-orm';
import { inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import {
  issueToProductionCommand,
  productionReportCommand,
  reverseDocumentMovementCommand,
  transferCommand,
} from '../../index';
import { balance, movement } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  clerk,
  countRows,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, inventoryMovementController } from './inventory-http-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const DAY = '2026-12-05';
const refused = (field: string) => ({
  refusalCode: inventoryCommandErrors.reversalNotAllowed.code,
  fields: [expect.objectContaining({ field })],
});

interface OwnedMovement {
  readonly movementId: string;
  readonly sourceDocument: { type: string; id: string | null; code: string };
}

async function reverse(owned: OwnedMovement, overrides: Record<string, unknown> = {}) {
  return runCommand(reverseDocumentMovementCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: DAY,
    movementId: owned.movementId,
    sourceDocument: owned.sourceDocument,
    reasonCode: 'wrong_weight',
    ...overrides,
  });
}

/** 10 kg on the floor, of which a report of `doc_a` consumed 4 and made 3 pieces. */
async function reportedDocument() {
  const materialId = await seedItem({ unit: 'KGM' });
  const outputId = await seedItem({ unit: 'NAR' });
  const storage = await seedLocation('storage');
  const floor = await seedLocation('production');
  const received = await receiveStockAt(materialId, storage, qty('10', 'KGM'));
  const issued = await runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: DAY,
    lines: [
      {
        stockKeyId: received.data.lines[0]?.toStockKeyId ?? '',
        quantity: qty('10', 'KGM'),
        toLocationId: floor,
      },
    ],
  });
  const materialKeyId = issued.data.lines[0]?.toStockKeyId ?? '';
  const sourceDocument = { type: 'doc_a', id: uuidv7(), code: 'DOC-1' };
  const { data: reported } = await runCommand(
    productionReportCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument,
      consumed: [{ stockKeyId: materialKeyId, quantity: qty('4', 'KGM') }],
      produced: [
        {
          itemId: outputId,
          variantId: null,
          quantity: qty('3', 'NAR'),
          toLocationId: floor,
          status: 'available',
        },
      ],
    },
  );
  const outputKeyId = reported.produced[0]?.toStockKeyId ?? '';
  return { movementId: reported.movementId, sourceDocument, materialKeyId, outputKeyId, floor };
}

async function storedMovement(movementId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(movement).where(eq(movement.id, movementId)),
  );
  return row;
}

describe('reverse a movement of a source document', () => {
  it('#1479 TC1 mirrors the report and brings its stock back', async () => {
    const report = await reportedDocument();
    expect(await balanceOf(report.materialKeyId)).toBe('6.000000');
    expect(await balanceOf(report.outputKeyId)).toBe('3.000000');

    const { data: reversed } = await reverse(report);

    expect(reversed.lineIds).toHaveLength(2);
    expect(await balanceOf(report.materialKeyId)).toBe('10.000000');
    expect(await balanceOf(report.outputKeyId)).toBe('0.000000');
  });

  it.each([
    ['of another type', { type: 'doc_b' }],
    ['with another id', { id: uuidv7() }],
    ['with no id', { id: null }],
    ['with another code', { code: 'DOC-2' }],
  ])('#1479 TC2 refuses an expected document %s', async (_name, change) => {
    const report = await reportedDocument();
    const movementsBefore = await countRows(movement);

    await expect(
      reverse({ ...report, sourceDocument: { ...report.sourceDocument, ...change } }),
    ).rejects.toMatchObject(refused('sourceDocument'));
    expect(await countRows(movement)).toBe(movementsBefore);
  });

  it('#1479 TC2 refuses a movement that names no document', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const received = await receiveStockAt(itemId, await seedLocation('storage'), qty('1', 'KGM'));

    await expect(
      reverse({
        movementId: received.data.movementId,
        sourceDocument: { type: 'doc_a', id: uuidv7(), code: 'DOC-1' },
      }),
    ).rejects.toMatchObject(refused('sourceDocument'));
  });

  it('#1479 TC2 refuses an issue against a material request, whose holds count it', async () => {
    const sourceDocument = { type: 'material_request', id: uuidv7(), code: 'MR-1' };
    const itemId = await seedItem({ unit: 'KGM' });
    const received = await receiveStockAt(itemId, await seedLocation('storage'), qty('1', 'KGM'));
    const issued = await runCommand(issueToProductionCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument,
      lines: [
        {
          stockKeyId: received.data.lines[0]?.toStockKeyId ?? '',
          quantity: qty('1', 'KGM'),
          toLocationId: await seedLocation('production'),
        },
      ],
    });

    await expect(
      reverse({ movementId: issued.data.movementId, sourceDocument }),
    ).rejects.toMatchObject(refused('movementId'));
  });

  it('#1479 TC3 leaves the public reversal refusing a movement of a document', async () => {
    const report = await reportedDocument();

    await expect(
      inventoryMovementController(database).reverseMovement(inventoryHttpRequest(branchId()), {
        commandId: uuidv7(),
        businessDate: DAY,
        movementId: report.movementId,
        sourceDocument: report.sourceDocument,
        reasonCode: 'wrong_weight',
      }),
    ).rejects.toMatchObject(refused('movementId'));
  });

  it('#1479 TC4 refuses a second reversal of the same movement', async () => {
    const report = await reportedDocument();
    await reverse(report);

    await expect(reverse(report)).rejects.toMatchObject(refused('movementId'));
    expect(await balanceOf(report.materialKeyId)).toBe('10.000000');
  });

  it('#1479 TC4 refuses to reverse the reversal', async () => {
    const report = await reportedDocument();
    const { data: reversed } = await reverse(report);

    await expect(reverse({ ...report, movementId: reversed.movementId })).rejects.toMatchObject(
      refused('movementId'),
    );
  });

  it('#1479 TC5 audits the reversal with the document it belongs to', async () => {
    const report = await reportedDocument();
    const { data: reversed } = await reverse(report);

    const recorded = await asUser(database, clerk(), (tx) =>
      tx
        .select({ field: auditEntryProbe.fieldName, after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entityId, reversed.movementId)),
    );
    expect(recorded).toEqual(
      expect.arrayContaining([
        { field: 'reversal_of', after: report.movementId },
        { field: 'source_document_type', after: 'doc_a' },
        { field: 'source_document_code', after: 'DOC-1' },
      ]),
    );
  });

  it('#1479 TC5 keeps the document on the mirror and records the reason and the note', async () => {
    const report = await reportedDocument();

    const { data: reversed } = await reverse(report, { note: 'Weighed twice' });

    expect(await storedMovement(reversed.movementId)).toMatchObject({
      movementType: 'reversal',
      reversalOf: report.movementId,
      sourceDocumentType: report.sourceDocument.type,
      sourceDocumentId: report.sourceDocument.id,
      sourceDocumentCode: report.sourceDocument.code,
      reasonCode: 'wrong_weight',
      note: 'Weighed twice',
    });
  });

  it('#1479 TC6 refuses output that is held for someone, and posts nothing', async () => {
    const report = await reportedDocument();
    await asUser(database, clerk(), (tx) =>
      tx
        .update(balance)
        .set({ reservedBase: '1' })
        .where(eq(balance.stockKeyId, report.outputKeyId)),
    );
    const movementsBefore = await countRows(movement);

    await expect(reverse(report)).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.insufficientStock.code,
    });
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await balanceOf(report.outputKeyId)).toBe('3.000000');
  });

  it('#1479 TC6 refuses output that was moved on, and posts nothing', async () => {
    const report = await reportedDocument();
    await runCommand(transferCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [
        {
          stockKeyId: report.outputKeyId,
          quantity: qty('1', 'NAR'),
          toLocationId: await seedLocation('production'),
        },
      ],
    });
    const movementsBefore = await countRows(movement);

    await expect(reverse(report)).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.insufficientStock.code,
    });
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await balanceOf(report.materialKeyId)).toBe('6.000000');
  });
});
