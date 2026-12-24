import { packingListErrors, supplierPortalErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { writeXlsx } from '@loomtiq/migration';
import { saveSeries } from '@loomtiq/numbering';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { commitPackingList } from '../../application/packing-list-commit';
import { previewPackingList } from '../../application/packing-list-preview';
import { readPackingListTemplate } from '../../application/packing-list-template';
import { issueGatePassCommand } from '../../index';
import { findDeclaredPackages } from '../../infra/declared-package-repository';
import { gatePass } from '../../infra/gate-pass-schema';
import { expectedReceipt } from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  createAprilYear,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  packingListCommandId,
  readAs,
  readerFor,
  UnitList,
} from './command-fixture';
import { insertSupplierUserRow } from './party-scope.sql-escape';
import {
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
} from './purchasing-fixtures';

const directory = new Directory();
const supplierA = directory.add('SUP-0001');
const supplierB = directory.add('SUP-0002');
const itemA = directory.add('item_a');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });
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
let orderCount = 0;

/** The signed-in supplier user of A (SUP-0001): an access row with its supplier, and a session as that user. */
async function supplierAUser(): Promise<SeededUser> {
  const userId = uuidv7();
  await asUser(database, home().user, (tx) =>
    insertSupplierUserRow(tx, { tenantId: home().tenant.id, userId, supplierId: supplierA }),
  );
  return { ...home().user, id: userId, email: 'SUP-0001.asha' };
}

async function confirmedLine(forSupplier: string, receivedValue?: string) {
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const number = `PO-${(orderCount += 1)}`;
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId: forSupplier,
      number,
      status: 'confirmed',
    });
    const purchaseOrderLineId = await insertOrderLine(tx, at(), {
      purchaseOrderId,
      itemId: itemA,
      lineNumber: 1,
      orderedValue: '100',
      orderedUnit: 'KGM',
    });
    if (receivedValue !== undefined) {
      const goodsReceiptId = await insertGoodsReceipt(tx, at(), {
        supplierId: forSupplier,
        status: 'confirmed',
      });
      await insertGoodsReceiptLine(tx, at(), {
        goodsReceiptId,
        purchaseOrderLineId,
        unit: 'KGM',
        acceptedValue: receivedValue,
      });
    }
    return number;
  });
}

function payloadFor(forSupplier: string, document: string, year?: string) {
  return {
    commandId: packingListCommandId({ supplierId: forSupplier, document, year }),
    supplierId: forSupplier,
    expectedArrivalDate: '2026-12-10',
    vehicleRef: null,
    replaces: null,
    fileFormat: 'xlsx',
    decimalSeparator: '.',
    dateFormat: 'YYYY-MM-DD',
    mapping: { fields: {}, attributes: {} },
  };
}

function fileOf(document: string, order: string, packages: [string, string][]) {
  return writeXlsx([
    {
      name: 'Packages',
      headerBlock: [
        ['Supplier document number', document],
        ['Document date', '2026-12-01'],
      ],
      headers,
      rows: packages.map(([name, quantity]) => [
        order,
        '1',
        'item_a',
        name,
        'box',
        null,
        quantity,
        'KGM',
        null,
        null,
        null,
      ]),
      textColumns: [6],
    },
  ]);
}

/** A commit as the user: a supplier session carries its supplier, staff carries none. */
async function commitAs(
  user: SeededUser,
  partyId: string | null,
  args: {
    forSupplier: string;
    document: string;
    order: string;
    packages: [string, string][];
    year?: string;
  },
) {
  const units = new UnitList();
  const base = readerFor(user, directory, () => Promise.resolve('2026-12-10'));
  return commitPackingList({
    reader: { ...base, partyId, ports: { ...base.ports, lookupUnits: units.lookup } },
    writer: await callerWith(user),
    options: { ...optionsFor(home(), directory, { units }), partyId },
    payload: payloadFor(args.forSupplier, args.document, args.year),
    fileBytes: await fileOf(args.document, args.order, args.packages),
  });
}

const receipts = () => asUser(database, home().user, (tx) => tx.select().from(expectedReceipt));
const passes = () => readAs(home().user, (tx) => tx.select().from(gatePass));

function issueAs(user: SeededUser, partyId: string | null, expectedReceiptId: string) {
  return callerWith(user).then((caller) =>
    executeCommand(caller, issueGatePassCommand({ ...optionsFor(home(), directory), partyId }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      expectedReceiptId,
      vehicleRef: 'VEH-0001',
      driverName: 'Sample Driver',
      sealRef: 'SEAL-001',
    }),
  );
}

describe('a supplier user submits its packing list and issues its gate pass', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    await asUser(database, home().user, (tx) =>
      saveSeries(tx, {
        tenantId: home().tenant.id,
        actorId: home().user.id,
        companyId: home().company.id,
        documentType: 'gate_pass',
        template: 'GP-{seq:5}',
      }),
    );
    orderCount = 0;
  });

  it('SUP-U02 TC1 records a submitted expected receipt of the supplier with a number, its packages and the user as actor', async () => {
    const user = await supplierAUser();
    const order = await confirmedLine(supplierA);
    const result = await commitAs(user, supplierA, {
      forSupplier: supplierA,
      document: 'PL-100',
      order,
      packages: [
        ['P1', '10'],
        ['P2', '15'],
      ],
    });
    expect(result.number).toMatch(/^ER-/);
    expect((await receipts())[0]).toMatchObject({
      id: result.expectedReceiptId,
      status: 'submitted',
      submittedBy: 'supplier',
      supplierId: supplierA,
      number: result.number,
      createdBy: user.id,
    });
    const packages = await readAs(home().user, (tx) =>
      findDeclaredPackages(tx, [result.expectedReceiptId]),
    );
    expect(packages.packages.map((row) => [row.label, row.quantityValue]).sort()).toEqual([
      ['P1', '10.000000'],
      ['P2', '15.000000'],
    ]);
    expect(await auditedValues(user, result.expectedReceiptId, 'supplier_id')).toEqual([supplierA]);
  });

  it("#1247 a supplier's packing list takes the financial year of our company", async () => {
    await createAprilYear(2026);
    await commitAs(await supplierAUser(), supplierA, {
      forSupplier: supplierA,
      document: '0001',
      order: await confirmedLine(supplierA),
      packages: [['P1', '10']],
      year: 'FY27',
    });
    expect((await receipts())[0]?.supplierDocumentYear).toBe('FY27');
  });

  it('SUP-U02 TC2 refuses the template, the preview and the commit that name another supplier, and writes nothing', async () => {
    const user = await supplierAUser();
    const order = await confirmedLine(supplierB);
    const before = await leftBehind(user);
    const notYours = { refusalCode: supplierPortalErrors.supplierNotYours.code };
    const namesB = {
      fields: [{ field: 'supplierId', message: expect.stringContaining(supplierB) }],
    };
    const reader = { ...readerFor(user, directory), partyId: supplierA };
    await expect(readPackingListTemplate(reader, { supplierId: supplierB })).rejects.toMatchObject({
      ...notYours,
      ...namesB,
    });
    await expect(
      previewPackingList(reader, {
        payload: payloadFor(supplierB, 'PL-200'),
        fileBytes: await fileOf('PL-200', order, [['P1', '10']]),
      }),
    ).rejects.toMatchObject({ ...notYours, ...namesB });
    await expect(
      commitAs(user, supplierA, {
        forSupplier: supplierB,
        document: 'PL-200',
        order,
        packages: [['P1', '10']],
      }),
    ).rejects.toMatchObject({ ...notYours, ...namesB });
    expect(await leftBehind(user)).toEqual(before);
    expect(await receipts()).toHaveLength(0);
  });

  it('SUP-U02 TC3 issues the gate pass of its own expected receipt as a supplier', async () => {
    const user = await supplierAUser();
    const own = await asUser(database, home().user, (tx) =>
      insertExpectedReceipt(tx, at(), { supplierId: supplierA, submittedBy: 'supplier' }),
    );
    const issued = await issueAs(user, supplierA, own);
    expect((await passes())[0]).toMatchObject({
      id: issued.data.gatePassId,
      expectedReceiptId: own,
      issuedByKind: 'supplier',
      issuedById: user.id,
    });
    expect(await auditedValues(user, issued.data.gatePassId, 'issued_by_kind')).toEqual([
      'supplier',
    ]);
  });

  it("SUP-U02 TC3 does not find another supplier's expected receipt", async () => {
    const user = await supplierAUser();
    const others = await asUser(database, home().user, (tx) =>
      insertExpectedReceipt(tx, at(), { supplierId: supplierB, submittedBy: 'supplier' }),
    );
    await expect(issueAs(user, supplierA, others)).rejects.toMatchObject({
      code: 'WRITE-002',
    });
    expect(await passes()).toHaveLength(0);
  });

  it('SUP-U02 TC4 records a buyer when our staff commits a packing list', async () => {
    const order = await confirmedLine(supplierA);
    const result = await commitAs(home().user, null, {
      forSupplier: supplierA,
      document: 'PL-300',
      order,
      packages: [['P1', '10']],
    });
    expect((await receipts())[0]).toMatchObject({
      id: result.expectedReceiptId,
      submittedBy: 'buyer',
    });
  });

  it('SUP-U02 TC4 records a buyer when our staff issues a gate pass', async () => {
    const staffReceipt = await asUser(database, home().user, (tx) =>
      insertExpectedReceipt(tx, at(), { supplierId: supplierB, submittedBy: 'buyer' }),
    );
    await issueAs(home().user, null, staffReceipt);
    expect((await passes())[0]).toMatchObject({ issuedByKind: 'buyer' });
  });

  it('SUP-U02 TC5 refuses a packing list over the confirmed goods receipts of a partly received line', async () => {
    const user = await supplierAUser();
    const order = await confirmedLine(supplierA, '60');
    await expect(
      commitAs(user, supplierA, {
        forSupplier: supplierA,
        document: 'PL-400',
        order,
        packages: [['P1', '43']],
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.rowsRefused.code });
    expect(await receipts()).toHaveLength(0);
  });

  it('SUP-U02 TC5 accepts a packing list just under the confirmed goods receipts of a partly received line', async () => {
    const user = await supplierAUser();
    const order = await confirmedLine(supplierA, '60');
    const passed = await commitAs(user, supplierA, {
      forSupplier: supplierA,
      document: 'PL-401',
      order,
      packages: [['P1', '42']],
    });
    expect((await receipts())[0]).toMatchObject({
      id: passed.expectedReceiptId,
      submittedBy: 'supplier',
    });
  });
});
