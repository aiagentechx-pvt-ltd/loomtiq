import { AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  packingListErrors,
  purchasingCommandErrors,
  purchasingLimits,
  purchasingMessages,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import { executeCommand, pruneReceiptBatch } from '@loomtiq/write';
import { commitPackingList } from '../../application/packing-list-commit';
import { previewPackingList } from '../../application/packing-list-preview';
import { readInboundBoard } from '../../application/read-board';
import {
  documentCommandTypes,
  expectedReceiptEdit,
  saveExpectedReceiptCommand,
  submitExpectedReceiptCommand,
  voidExpectedReceiptCommand,
} from '../../index';
import { findDeclaredPackages } from '../../infra/declared-package-repository';
import { expectedReceipt } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createAprilYear,
  createSeries,
  database,
  Directory,
  EntryLimits,
  home,
  optionsFor,
  otherBranch,
  packingListCommandId,
  readerFor,
  UnitList,
  type Home,
} from './command-fixture';
import { insertGoodsReceipt, insertOrder, insertOrderLine } from './purchasing-fixtures';

const directory = new Directory();
let orderCount = 0;
const supplierId = directory.add('SUP-P');
const otherSupplierId = directory.add('SUP-Q');
const itemA = directory.add('ITEM-A');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });
const MILLISECONDS_PER_DAY = 86_400_000;
const headers = [
  'Purchase order',
  'Order line',
  'Item code',
  'Package number',
  'Package type',
  'Lot',
  'Quantity',
  'Unit',
  'Net weight',
  'Gross weight',
  'Weight unit',
];

async function openLine(orderedValue = '100', orderHome = home()) {
  const writer = { tenant: orderHome.tenant, branchId: orderHome.branch.id };
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const number = `PO-${(orderCount += 1)}`;
    const purchaseOrderId = await insertOrder(tx, writer, {
      supplierId,
      number,
      status: 'confirmed',
    });
    return {
      number,
      lineId: await insertOrderLine(tx, writer, {
        purchaseOrderId,
        itemId: itemA,
        lineNumber: 1,
        orderedValue,
        orderedUnit: 'MTR',
      }),
    };
  });
}

/** A confirmed order of lines numbered from 1, each with 1,000 m of the item; returns its number. */
async function orderOfLines(lineCount: number): Promise<string> {
  const number = `PO-${(orderCount += 1)}`;
  await asUser(database, home().user, async (tx: AppDatabase) => {
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId,
      number,
      status: 'confirmed',
    });
    for (let lineNumber = 1; lineNumber <= lineCount; lineNumber += 1) {
      await insertOrderLine(tx, at(), {
        purchaseOrderId,
        itemId: itemA,
        lineNumber,
        orderedValue: '1000',
        orderedUnit: 'MTR',
      });
    }
  });
  return number;
}

interface PackingListFile {
  document: string;
  order: string;
  packages: [string, string][];
  units?: UnitList;
  limits?: EntryLimits;
  replaces?: string | null;
  supplierId?: string;
  importHome?: Home;
  /** The document's own date in the header block; 1 December 2026 when left out, null for none. */
  documentDate?: string | null;
  arrivalDate?: string;
  /** The order line of the package at this place in the list; line 1 when left out. */
  orderLineOf?: (index: number) => string;
}

function readerOf(file: PackingListFile) {
  const importHome = file.importHome ?? home();
  const base = readerFor(home().user, directory, () => Promise.resolve('2026-12-10'));
  const units = file.units ?? new UnitList();
  const limits = file.limits ?? new EntryLimits();
  return {
    ...base,
    activeBranchId: importHome.branch.id,
    ports: { ...base.ports, lookupUnits: units.lookup, entryDecimals: limits.read },
  };
}

function previewPayloadOf(file: PackingListFile) {
  return {
    supplierId: file.supplierId ?? supplierId,
    expectedArrivalDate: file.arrivalDate ?? '2026-12-10',
    vehicleRef: null,
    replaces: file.replaces ?? null,
    fileFormat: 'xlsx',
    decimalSeparator: '.',
    dateFormat: 'YYYY-MM-DD',
    mapping: { fields: {}, attributes: {} },
  };
}

function fileBytesOf(file: PackingListFile) {
  return writeXlsx([
    {
      name: 'Packages',
      headerBlock: [
        ['Supplier document number', file.document],
        ['Document date', file.documentDate === undefined ? '2026-12-01' : file.documentDate],
      ],
      headers,
      rows: file.packages.map(([name, qty], index) => [
        file.order,
        file.orderLineOf?.(index) ?? '1',
        'ITEM-A',
        name,
        'box',
        null,
        qty,
        'MTR',
        null,
        null,
        null,
      ]),
      textColumns: [6],
    },
  ]);
}

async function previewOf(file: PackingListFile) {
  return previewPackingList(readerOf(file), {
    payload: previewPayloadOf(file),
    fileBytes: await fileBytesOf(file),
  });
}

async function commitOf(
  args: PackingListFile & { commandId?: string | null; granted?: readonly string[] },
) {
  const importHome = args.importHome ?? home();
  const { replaces, supplierId: forSupplier } = previewPayloadOf(args);
  const commandId =
    args.commandId ??
    packingListCommandId({
      supplierId: forSupplier,
      document: args.document,
      replaces,
      branchId: importHome.branch.id,
    });
  return commitPackingList({
    reader: readerOf(args),
    writer: await callerWith(home().user, args.granted),
    options: optionsFor(importHome, directory, { units: args.units, limits: args.limits }),
    payload: { ...previewPayloadOf(args), commandId },
    fileBytes: await fileBytesOf(args),
  });
}

async function voidReceipt(expectedReceiptId: string, expectedVersion: number) {
  await executeCommand(
    await callerWith(home().user),
    voidExpectedReceiptCommand(optionsFor(home(), directory)),
    {
      commandId: uuidv7(),
      expectedReceiptId,
      expectedVersion,
      reason: 'Corrected packing list.',
    },
  );
}

async function openLineFor(forSupplier: string, orderedValue = '100') {
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const number = `PO-${(orderCount += 1)}`;
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId: forSupplier,
      number,
      status: 'confirmed',
    });
    return {
      number,
      lineId: await insertOrderLine(tx, at(), {
        purchaseOrderId,
        itemId: itemA,
        lineNumber: 1,
        orderedValue,
        orderedUnit: 'MTR',
      }),
    };
  });
}

async function saveDraftReceipt(args: {
  lineId: string;
  document: string;
  forSupplier?: string;
  replaces?: string | null;
}) {
  return executeCommand(
    await callerWith(home().user),
    saveExpectedReceiptCommand(optionsFor(home(), directory)),
    {
      commandId: uuidv7(),
      expectedReceiptId: null,
      expectedVersion: null,
      supplierId: args.forSupplier ?? supplierId,
      expectedArrivalDate: '2026-12-10',
      supplierDocumentRef: args.document,
      vehicleRef: null,
      replaces: args.replaces ?? null,
      source: null,
      lines: [
        {
          purchaseOrderLineId: args.lineId,
          quantity: { value: '10', unit: 'MTR' },
          supplierLotCode: null,
          units: [],
        },
      ],
    },
  );
}

const receipts = () => asUser(database, home().user, (tx) => tx.select().from(expectedReceipt));

describe('committing a packing list', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    orderCount = 0;
  });

  it('#1189 TC2 refuses a list of more packages than one receipt may declare, and stores nothing', async () => {
    const packageCount = purchasingLimits.labelsPerReceiptMax + 1;
    const order = await orderOfLines(
      Math.ceil(packageCount / purchasingLimits.declaredUnitsPerLineMax),
    );

    const attempt = commitOf({
      document: 'PL-LARGE',
      order,
      packages: Array.from({ length: packageCount }, (_, index) => [`P${index}`, '1']),
      orderLineOf: (index) =>
        String(Math.floor(index / purchasingLimits.declaredUnitsPerLineMax) + 1),
    });

    await expect(attempt).rejects.toMatchObject({
      fields: [{ field: 'lines', message: purchasingMessages.tooManyPackages }],
    });
    expect(await receipts()).toEqual([]);
  });

  it('#45 TC1 saves and submits one expected receipt with every package on the board', async () => {
    const first = await openLine();
    const result = await commitOf({
      document: 'PL-100',
      order: first.number,
      packages: [
        ['P1', '10'],
        ['P2', '15'],
      ],
    });
    expect(result.number).toMatch(/^ER-/);
    expect((await receipts())[0]).toMatchObject({
      id: result.expectedReceiptId,
      status: 'submitted',
      supplierDocumentRef: 'PL-100',
    });
    const packages = await asUser(database, home().user, (tx) =>
      findDeclaredPackages(tx, [result.expectedReceiptId]),
    );
    expect(packages.packages.map((row) => [row.label, row.quantityValue]).sort()).toEqual([
      ['P1', '10.000000'],
      ['P2', '15.000000'],
    ]);
    const board = await readInboundBoard(
      readerFor(home().user, directory, () => Promise.resolve('2026-12-10')),
      {},
    );
    expect(board.rows).toContainEqual(
      expect.objectContaining({ expectedReceiptId: result.expectedReceiptId, stage: 'expected' }),
    );
  });

  it('#1292 TC5 answers a list sent again after the branch was connected with its receipt', async () => {
    const order = await orderOfLines(1);
    const sent: PackingListFile = { document: 'PL-FINE', order, packages: [['P1', '1.235']] };
    const first = await commitOf(sent);
    const limits = new EntryLimits().connect({ MTR: 2 });

    const again = await commitOf({ ...sent, limits });

    expect(again.expectedReceiptId).toBe(first.expectedReceiptId);
    await expect(commitOf({ ...sent, document: 'PL-NEW', limits })).rejects.toMatchObject({
      refusalCode: packingListErrors.rowsRefused.code,
      fields: [
        expect.objectContaining({
          message: expect.stringContaining(purchasingCommandErrors.tooManyDecimals.code),
        }),
      ],
    });
  });

  it('#1292 TC5 previews a finer list of an arrived document as refused, so it replaces nothing', async () => {
    const order = await orderOfLines(1);
    await commitOf({ document: 'PL-LIVE', order, packages: [['P1', '1.23']] });

    const preview = await previewOf({
      document: 'PL-LIVE',
      order,
      packages: [['P1', '1.235']],
      limits: new EntryLimits().connect({ MTR: 2 }),
    });

    expect(preview.rows.map((row) => row.issues.map((issue) => issue.code))).toEqual([
      [purchasingCommandErrors.tooManyDecimals.code],
    ]);
  });

  it('#45 TC2 and TC3 keep one receipt on replay and refuse a changed body', async () => {
    const first = await openLine();
    const once = await commitOf({
      document: 'PL-100',
      order: first.number,
      packages: [['P1', '10']],
    });
    expect(
      await commitOf({ document: 'PL-100', order: first.number, packages: [['P1', '10']] }),
    ).toEqual(once);
    expect(await receipts()).toHaveLength(1);
    await expect(
      commitOf({ document: 'PL-100', order: first.number, packages: [['P1', '11']] }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#530 TC7 answers a list already received with its first receipt, also after old command receipts are pruned', async () => {
    const order = await openLine();
    const list: PackingListFile = {
      document: 'PL-RECEIVED',
      order: order.number,
      packages: [['P1', '10']],
    };
    const first = await commitOf(list);
    await asUser(database, home().user, (tx) =>
      tx.update(expectedReceipt).set({ status: 'received' }),
    );
    const nextYear = new Date(Date.now() + 365 * MILLISECONDS_PER_DAY);
    await asUser(database, home().user, (tx) =>
      pruneReceiptBatch(tx, nextYear, { keepCommandTypes: documentCommandTypes }),
    );

    expect(await commitOf(list)).toEqual(first);
    expect(await receipts()).toHaveLength(1);
  });

  it('#45 TC7 refuses inactive units, beyond tolerance, and a wrong command id', async () => {
    const first = await openLine();
    const units = new UnitList();
    units.add('MTR', 6, false);
    await expect(
      commitOf({ document: 'PL-UNIT', order: first.number, packages: [['P1', '10']], units }),
    ).rejects.toMatchObject({
      refusalCode: packingListErrors.rowsRefused.code,
      fields: [
        expect.objectContaining({
          message: expect.stringContaining(purchasingCommandErrors.unitUnknown.code),
        }),
      ],
    });
    const open = await openLine('10');
    await executeCommand(
      await callerWith(home().user),
      saveExpectedReceiptCommand(optionsFor(home(), directory)),
      {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId,
        expectedArrivalDate: '2026-12-10',
        supplierDocumentRef: 'PL-DECL',
        vehicleRef: null,
        replaces: null,
        source: null,
        lines: [
          {
            purchaseOrderLineId: open.lineId,
            quantity: { value: '10', unit: 'MTR' },
            supplierLotCode: null,
            units: [],
          },
        ],
      },
    );
    await expect(
      commitOf({ document: 'PL-TOL', order: open.number, packages: [['P1', '1']] }),
    ).rejects.toMatchObject({
      refusalCode: packingListErrors.rowsRefused.code,
      fields: [
        expect.objectContaining({
          message: expect.stringContaining(purchasingCommandErrors.declaredBeyondTolerance.code),
        }),
      ],
    });
    await expect(
      commitOf({
        document: 'PL-CMD',
        order: (await openLine()).number,
        packages: [['P1', '10']],
        commandId: uuidv7(),
      }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'commandId' }] });
  });

  it('#45 TC8 finishes a draft when the file is sent again after a failed submit', async () => {
    const first = await openLine();
    const commandId = packingListCommandId({ supplierId, document: 'PL-RETRY' });
    const unit = {
      label: 'P1',
      typeKey: 'box',
      lotCode: null,
      quantity: { value: '10', unit: 'MTR' },
      netWeight: null,
      grossWeight: null,
      attributes: [],
    };
    await executeCommand(
      await callerWith(home().user),
      saveExpectedReceiptCommand(optionsFor(home(), directory)),
      {
        commandId,
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId,
        expectedArrivalDate: '2026-12-10',
        supplierDocumentRef: 'PL-RETRY',
        supplierDocumentDate: '2026-12-01',
        vehicleRef: null,
        replaces: null,
        source: { systemKey: 'packing_list_file', externalId: 'PL-RETRY' },
        lines: [
          {
            purchaseOrderLineId: first.lineId,
            quantity: { value: '10', unit: 'MTR' },
            supplierLotCode: null,
            units: [unit],
          },
        ],
      },
    );
    const finished = await commitOf({
      document: 'PL-RETRY',
      order: first.number,
      packages: [['P1', '10']],
    });
    expect(finished.commandId).toBe(commandId);
    expect((await receipts())[0]).toMatchObject({ status: 'submitted', number: finished.number });
  });

  it('#1033 TC2 refuses a user without the expected-receipt edit key before anything is saved', async () => {
    const first = await openLine();
    const editKey = permissionKey(expectedReceiptEdit);
    await expect(
      commitOf({
        document: 'PL-NO-EDIT',
        order: first.number,
        packages: [['P1', '10']],
        granted: ALL_KEYS.filter((key) => key !== editKey),
      }),
    ).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
      message: expect.stringContaining(editKey),
    });
    expect(await receipts()).toEqual([]);
  });

  it('#317 TC1 a corrected file with replaces naming the voided receipt makes a new receipt', async () => {
    const first = await openLine();
    const original = await commitOf({
      document: 'PL-REPLACE',
      order: first.number,
      packages: [['P1', '10']],
    });
    await voidReceipt(original.expectedReceiptId, 2);
    const corrected = await commitOf({
      document: 'PL-REPLACE',
      order: first.number,
      packages: [['P1', '12']],
      replaces: original.expectedReceiptId,
    });
    expect(corrected.expectedReceiptId).not.toBe(original.expectedReceiptId);
    expect(corrected.number).toMatch(/^ER-/);
    const stored = await receipts();
    expect(stored).toHaveLength(2);
    expect(stored.find((row) => row.id === corrected.expectedReceiptId)).toMatchObject({
      status: 'submitted',
      supplierDocumentRef: 'PL-REPLACE',
      replaces: original.expectedReceiptId,
    });
    expect(stored.find((row) => row.id === original.expectedReceiptId)?.status).toBe('voided');
  });

  it('#1171 TC1 imports a document at another branch once its first receipt is voided', async () => {
    const homeLine = await openLine();
    const first = await commitOf({
      document: 'PL-MOVED',
      order: homeLine.number,
      packages: [['P1', '10']],
    });
    await voidReceipt(first.expectedReceiptId, 2);
    const importHome = otherBranch();
    await createSeries(importHome, 'B-');
    const otherLine = await openLine('100', importHome);

    const moved = await commitOf({
      document: 'PL-MOVED',
      order: otherLine.number,
      packages: [['P1', '10']],
      importHome,
    });

    expect((await receipts()).find((row) => row.id === moved.expectedReceiptId)).toMatchObject({
      branchId: importHome.branch.id,
      status: 'submitted',
      supplierDocumentRef: 'PL-MOVED',
      replaces: null,
    });
  });

  it('#1171 TC2 refuses a document at another branch while its first receipt is live', async () => {
    const homeLine = await openLine();
    await commitOf({ document: 'PL-LIVE', order: homeLine.number, packages: [['P1', '10']] });
    const importHome = otherBranch();
    const otherLine = await openLine('100', importHome);

    await expect(
      commitOf({
        document: 'PL-LIVE',
        order: otherLine.number,
        packages: [['P1', '10']],
        importHome,
      }),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.supplierDocumentInUse.code,
    });
    expect(await receipts()).toHaveLength(1);
  });

  it('#317 TC2 replaces naming a live, other-supplier or other-document receipt is replaces_invalid', async () => {
    const ours = await openLine();
    const live = await commitOf({
      document: 'PL-LIVE',
      order: ours.number,
      packages: [['P1', '10']],
    });
    await expect(
      commitOf({
        document: 'PL-LIVE',
        order: ours.number,
        packages: [['P1', '11']],
        replaces: live.expectedReceiptId,
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.replacesInvalid.code });

    const other = await openLineFor(otherSupplierId);
    const otherReceipt = await saveDraftReceipt({
      lineId: other.lineId,
      document: 'PL-OTHER-SUP',
      forSupplier: otherSupplierId,
    });
    await executeCommand(
      await callerWith(home().user),
      submitExpectedReceiptCommand(optionsFor(home(), directory)),
      {
        commandId: uuidv7(),
        expectedReceiptId: otherReceipt.data.expectedReceiptId,
        expectedVersion: 1,
      },
    );
    await voidReceipt(otherReceipt.data.expectedReceiptId, 2);
    await expect(
      commitOf({
        document: 'PL-CROSS',
        order: ours.number,
        packages: [['P1', '10']],
        replaces: otherReceipt.data.expectedReceiptId,
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.replacesInvalid.code });

    const otherDoc = await commitOf({
      document: 'PL-DOC-A',
      order: ours.number,
      packages: [['P1', '10']],
    });
    await voidReceipt(otherDoc.expectedReceiptId, 2);
    await expect(
      commitOf({
        document: 'PL-DOC-B',
        order: ours.number,
        packages: [['P1', '10']],
        replaces: otherDoc.expectedReceiptId,
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.replacesInvalid.code });
  });

  it('#317 TC3 without replaces while a live New ASN carries the number is supplier_document_in_use', async () => {
    const first = await openLine();
    await saveDraftReceipt({ lineId: first.lineId, document: 'PL-ASN' });
    await expect(
      commitOf({ document: 'PL-ASN', order: first.number, packages: [['P1', '10']] }),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.supplierDocumentInUse.code,
    });
  });

  it('#317 TC4 of two concurrent saves of the same supplier document, one gets supplier_document_in_use', async () => {
    const first = await openLine();
    const outcomes = await Promise.allSettled([
      saveDraftReceipt({ lineId: first.lineId, document: 'PL-RACE' }),
      saveDraftReceipt({ lineId: first.lineId, document: 'PL-RACE' }),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const refused = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(refused).toMatchObject({
      reason: { refusalCode: purchasingCommandErrors.supplierDocumentInUse.code },
    });
  });

  it('#1173 TC1 a file that declares the whole open quantity is answered again, not refused', async () => {
    const first = await openLine('100');
    const file: PackingListFile = {
      document: 'PL-FULL',
      order: first.number,
      packages: [['P1', '100']],
    };
    const once = await commitOf(file);

    const preview = await previewOf(file);
    expect(preview.rows.map((row) => row.outcome)).toEqual(['ready']);
    expect(preview.lines[0]?.alreadyDeclared).toEqual({ value: '0', unit: 'MTR' });
    expect(preview.liveReceipt).toMatchObject({ id: once.expectedReceiptId, status: 'submitted' });

    expect(await commitOf(file)).toEqual(once);
    expect(await receipts()).toHaveLength(1);
  });

  it('#1173 TC2 the same file after a void makes a new receipt that replaces the voided one', async () => {
    const first = await openLine('100');
    const file: PackingListFile = {
      document: 'PL-AGAIN',
      order: first.number,
      packages: [['P1', '100']],
    };
    const voided = await commitOf(file);
    await voidReceipt(voided.expectedReceiptId, 2);

    const { commandId } = await previewOf(file);
    const again = await commitOf({ ...file, commandId });

    expect(again.expectedReceiptId).not.toBe(voided.expectedReceiptId);
    expect((await receipts()).find((row) => row.id === again.expectedReceiptId)).toMatchObject({
      status: 'submitted',
      replaces: voided.expectedReceiptId,
    });
    expect(await commitOf({ ...file, commandId })).toEqual(again);
  });

  it('#1173 TC3 each corrected file replaces the newest voided receipt of its document', async () => {
    const first = await openLine('100');
    const importAndVoid = async (quantity: string) => {
      const file: PackingListFile = {
        document: 'PL-CHAIN',
        order: first.number,
        packages: [['P1', quantity]],
      };
      const { commandId } = await previewOf(file);
      const { expectedReceiptId } = await commitOf({ ...file, commandId });
      await voidReceipt(expectedReceiptId, 2);
      return expectedReceiptId;
    };
    const original = await importAndVoid('100');
    const corrected = await importAndVoid('90');
    const correctedAgain = await importAndVoid('80');

    const stored = new Map((await receipts()).map((row) => [row.id, row.replaces]));
    expect(stored.size).toBe(3);
    expect(stored.get(original)).toBeNull();
    expect(stored.get(corrected)).toBe(original);
    expect(stored.get(correctedAgain)).toBe(corrected);
  });

  it('#1173 TC4 a document in use is refused as in use, not as beyond tolerance', async () => {
    const first = await openLine('10');
    await saveDraftReceipt({ lineId: first.lineId, document: 'PL-IN-USE' });
    await expect(
      commitOf({ document: 'PL-IN-USE', order: first.number, packages: [['P1', '10']] }),
    ).rejects.toMatchObject({ refusalCode: purchasingCommandErrors.supplierDocumentInUse.code });
  });

  it('#1292 TC5 refuses a document in use as in use, not for a quantity beyond the entry limit', async () => {
    const first = await openLine();
    await saveDraftReceipt({ lineId: first.lineId, document: 'PL-IN-USE' });
    await expect(
      commitOf({
        document: 'PL-IN-USE',
        order: first.number,
        packages: [['P1', '1.235']],
        limits: new EntryLimits().connect({ MTR: 2 }),
      }),
    ).rejects.toMatchObject({ refusalCode: purchasingCommandErrors.supplierDocumentInUse.code });
  });

  it('#1173 TC5 a replaces that names an unknown receipt is replaces_invalid', async () => {
    const first = await openLine();
    await expect(
      commitOf({
        document: 'PL-UNKNOWN',
        order: first.number,
        packages: [['P1', '10']],
        replaces: uuidv7(),
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.replacesInvalid.code });
  });

  it('#1173 TC6 an import whose stored receipt is voided is refused, not reported as imported', async () => {
    const first = await openLine('100');
    const original: PackingListFile = {
      document: 'PL-STALE',
      order: first.number,
      packages: [['P1', '100']],
    };
    const replaced = await commitOf(original);
    await voidReceipt(replaced.expectedReceiptId, 2);
    const corrected = { ...original, replaces: replaced.expectedReceiptId };
    await voidReceipt((await commitOf(corrected)).expectedReceiptId, 2);

    await expect(commitOf(corrected)).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.expectedReceiptVoided.code,
    });
  });

  describe('a document number used again in a later year', () => {
    const inFirstYear = '2027-03-30';
    const inSecondYear = '2027-04-02';

    /** Imports the file as the screen does, with the command id its preview gives. */
    const importList = async (file: PackingListFile) =>
      commitOf({ ...file, commandId: (await previewOf(file)).commandId });

    const listDated = async (documentDate: string | null): Promise<PackingListFile> => ({
      document: '0001',
      order: (await openLine()).number,
      packages: [['P1', '10']],
      documentDate,
    });

    it('#1247 TC1 the same file again in its financial year returns the first receipt', async () => {
      await createAprilYear(2026);
      const list = await listDated(inFirstYear);

      const first = await importList(list);

      expect(await importList(list)).toEqual(first);
      expect(await receipts()).toHaveLength(1);
    });

    it('#1247 TC2 the number in the next financial year makes a new receipt while the first is live', async () => {
      await createAprilYear(2026);
      await createAprilYear(2027);
      const list = await listDated(inFirstYear);
      const first = await importList(list);
      const nextYearList = { ...list, documentDate: inSecondYear };

      expect((await previewOf(nextYearList)).liveReceipt).toBeNull();
      const second = await importList(nextYearList);

      expect(second.expectedReceiptId).not.toBe(first.expectedReceiptId);
      const stored = new Map((await receipts()).map((row) => [row.id, row]));
      expect(stored.get(first.expectedReceiptId)).toMatchObject({
        status: 'submitted',
        supplierDocumentYear: 'FY27',
      });
      expect(stored.get(second.expectedReceiptId)).toMatchObject({
        status: 'submitted',
        supplierDocumentYear: 'FY28',
        replaces: null,
      });
    });

    it("#1247 TC2 the next year's document does not replace a voided one of this year", async () => {
      await createAprilYear(2026);
      await createAprilYear(2027);
      const list = await listDated(inFirstYear);
      await voidReceipt((await importList(list)).expectedReceiptId, 2);

      const second = await importList({ ...list, documentDate: inSecondYear });

      const stored = (await receipts()).find((row) => row.id === second.expectedReceiptId);
      expect(stored).toMatchObject({ status: 'submitted', replaces: null });
    });

    it.each([
      ['contents', { packages: [['P1', '11']] }],
      ['date in the same year', { documentDate: '2027-03-29' }],
    ] satisfies [string, Partial<PackingListFile>][])(
      '#1247 TC3 the number again in its year with another %s is an idempotency conflict',
      async (_change, change) => {
        await createAprilYear(2026);
        const list = await listDated(inFirstYear);
        await importList(list);

        await expect(importList({ ...list, ...change })).rejects.toMatchObject({
          code: 'idempotency_conflict',
        });
        expect(await receipts()).toHaveLength(1);
      },
    );

    it('#1247 TC4 a file without a document date belongs to the year of its arrival', async () => {
      await createAprilYear(2026);
      await createAprilYear(2027);
      const list = { ...(await listDated(null)), arrivalDate: inFirstYear };
      const first = await importList(list);

      expect(await importList(list)).toEqual(first);
      await voidReceipt(first.expectedReceiptId, 2);
      const second = await importList({ ...list, arrivalDate: inSecondYear });

      const stored = new Map((await receipts()).map((row) => [row.id, row]));
      expect(stored.get(first.expectedReceiptId)?.supplierDocumentYear).toBe('FY27');
      expect(stored.get(second.expectedReceiptId)).toMatchObject({
        supplierDocumentYear: 'FY28',
        replaces: null,
      });
    });

    it('#1247 TC4 a file without a document date is in use while a receipt of any year awaits its goods', async () => {
      const list = { ...(await listDated(null)), arrivalDate: '2026-12-30' };
      const { expectedReceiptId } = await importList(list);
      const arrivesLater = { ...list, arrivalDate: '2027-01-02' };

      expect((await previewOf(arrivesLater)).liveReceipt).toMatchObject({ id: expectedReceiptId });
      await expect(importList(arrivesLater)).rejects.toMatchObject({
        refusalCode: purchasingCommandErrors.supplierDocumentInUse.code,
      });
      expect(await receipts()).toHaveLength(1);
    });

    it('#1247 TC4 a number whose goods were received last year is free for a file without a document date', async () => {
      const list = { ...(await listDated(null)), arrivalDate: '2026-12-30' };
      const { expectedReceiptId } = await importList(list);
      await asUser(database, home().user, (tx) =>
        insertGoodsReceipt(tx, at(), { supplierId, expectedReceiptId, status: 'confirmed' }),
      );

      const second = await importList({ ...list, arrivalDate: '2027-04-02' });

      const stored = (await receipts()).find((row) => row.id === second.expectedReceiptId);
      expect(stored).toMatchObject({ status: 'submitted', supplierDocumentYear: '2027' });
    });

    it('#1247 a receipt typed by hand is refused while the imported list is live in another year', async () => {
      const order = await openLine();
      await importList({
        document: '0001',
        order: order.number,
        packages: [['P1', '10']],
        documentDate: '2027-01-04',
      });

      await expect(
        saveDraftReceipt({ lineId: order.lineId, document: '0001' }),
      ).rejects.toMatchObject({
        refusalCode: purchasingCommandErrors.supplierDocumentInUse.code,
      });
    });

    it('#1247 a company without financial years goes by the calendar year', async () => {
      const list = await listDated('2026-12-30');
      const first = await importList(list);

      expect(await importList(list)).toEqual(first);
      await importList({ ...list, documentDate: '2027-01-04' });

      const years = (await receipts()).map((row) => row.supplierDocumentYear);
      expect(years.sort()).toEqual(['2026', '2027']);
    });

    it('#1247 a list imported before its financial year was set up is still found', async () => {
      const list = await listDated(inFirstYear);
      const { expectedReceiptId } = await importList(list);
      await createAprilYear(2026);

      expect((await previewOf(list)).liveReceipt).toMatchObject({ id: expectedReceiptId });
      await expect(importList(list)).rejects.toMatchObject({
        refusalCode: purchasingCommandErrors.supplierDocumentInUse.code,
      });

      await voidReceipt(expectedReceiptId, 2);
      const again = await importList(list);
      const stored = (await receipts()).find((row) => row.id === again.expectedReceiptId);
      expect(stored?.replaces).toBe(expectedReceiptId);
    });

    it('#1247 a document date that is not a date refuses every row', async () => {
      const list = await listDated('30 March');

      const preview = await previewOf(list);

      expect(preview.readyCount).toBe(0);
      expect(preview.rows[0]?.issues).toEqual([
        {
          code: packingListErrors.documentDateInvalid.code,
          field: 'supplierDocumentDate',
          message: packingListErrors.documentDateInvalid.message,
          value: '30 March',
        },
      ]);
      await expect(commitOf({ ...list, commandId: preview.commandId })).rejects.toMatchObject({
        refusalCode: packingListErrors.rowsRefused.code,
      });
      expect(await receipts()).toEqual([]);
    });
  });

  it("#45 TC1 stores each package's supplier attributes", async () => {
    const first = await openLine();
    const attributeHeaders = [...headers, 'Actual length (MTR)', 'Dyed on'];
    const commandId = packingListCommandId({ supplierId, document: 'PL-ATTR-COMMIT' });
    const result = await commitPackingList({
      reader: readerFor(home().user, directory, () => Promise.resolve('2026-12-10')),
      writer: await callerWith(home().user),
      options: optionsFor(home(), directory),
      payload: {
        commandId,
        supplierId,
        expectedArrivalDate: '2026-12-10',
        vehicleRef: null,
        fileFormat: 'xlsx',
        decimalSeparator: '.',
        dateFormat: 'YYYY-MM-DD',
        mapping: { fields: {}, attributes: {} },
      },
      fileBytes: await writeXlsx([
        {
          name: 'Packages',
          headerBlock: [
            ['Supplier document number', 'PL-ATTR-COMMIT'],
            ['Document date', '2026-12-01'],
          ],
          headers: attributeHeaders,
          rows: [
            [
              first.number,
              '1',
              'ITEM-A',
              'P1',
              'roll',
              null,
              '10',
              'MTR',
              null,
              null,
              null,
              '12.500000',
              '2026-12-01',
            ],
          ],
          textColumns: [6, 11],
        },
      ]),
    });
    const stored = await asUser(database, home().user, (tx) =>
      findDeclaredPackages(tx, [result.expectedReceiptId]),
    );
    expect(stored.packages).toEqual([
      expect.objectContaining({ label: 'P1', typeKey: 'roll', quantityValue: '10.000000' }),
    ]);
    expect(stored.attributes).toHaveLength(2);
    expect(stored.attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          attributeCode: 'actual_length',
          valueDecimal: '12.500000',
          valueUnit: 'MTR',
          source: 'supplier',
        }),
        expect.objectContaining({
          attributeCode: 'dyed_on',
          valueDate: '2026-12-01',
          source: 'supplier',
        }),
      ]),
    );
  });
});
