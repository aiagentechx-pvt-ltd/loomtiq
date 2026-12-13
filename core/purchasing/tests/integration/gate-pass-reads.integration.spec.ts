import { randomUUID } from 'node:crypto';
import { gatePassSheetSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readGatePassByCode, readGatePassSheet } from '../../application/read-gate-pass';
import {
  issueGatePassCommand,
  saveExpectedReceiptCommand,
  submitExpectedReceiptCommand,
} from '../../index';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readerFor,
} from './command-fixture';
import { placeOrder, type Parties } from './receiving-fixture';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const packageOf = (value: string, unit: string, label: string) => ({
  label,
  typeKey: 'box',
  quantity: { value, unit },
  lotCode: null,
  netWeight: null,
  grossWeight: null,
  attributes: [],
});

/** Line one of the order holds 10 EA, line two 5 KG; each line is declared as the packages given. */
const LINES = [
  {
    quantity: { value: '10', unit: 'EA' },
    packages: ['3', '3', '4'],
  },
  {
    quantity: { value: '5', unit: 'KG' },
    packages: ['2', '3'],
  },
];

/** A submitted expected receipt over the first `lineCount` order lines. */
async function submittedReceipt(lineCount: number): Promise<string> {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(caller, saveExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    supplierId: parties.supplierId,
    expectedArrivalDate: '2026-12-05',
    expectedReceiptId: null,
    expectedVersion: null,
    supplierDocumentRef: `SUP-DOC-${randomUUID()}`,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: LINES.slice(0, lineCount).map(({ quantity, packages }, index) => ({
      purchaseOrderLineId: lineIds[index] ?? '',
      quantity,
      supplierLotCode: index === 0 ? 'LOT-A' : null,
      units: packages.map((value, number) =>
        packageOf(value, quantity.unit, `item_a-${index}-${number}`),
      ),
    })),
  });
  const expectedReceiptId = saved.data.expectedReceiptId;
  await executeCommand(caller, submitExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId,
    expectedVersion: 1,
  });
  return expectedReceiptId;
}

async function issuePass(expectedReceiptId: string) {
  const at = home();
  const issued = await executeCommand(
    await callerWith(at.user),
    issueGatePassCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      expectedReceiptId,
      vehicleRef: 'VEH-0001',
      driverName: 'Sample Driver',
      sealRef: null,
    },
  );
  return issued.data;
}

const reader = () => readerFor(home().user, directory);

describe('gate pass reads', () => {
  beforeEach(async () => {
    await database.reset();
    const at = home();
    await createSeries(at);
    await asUser(database, at.user, (tx) =>
      saveSeries(tx, {
        tenantId: at.tenant.id,
        actorId: at.user.id,
        companyId: at.company.id,
        documentType: 'gate_pass',
        template: 'GP-{seq:5}',
      }),
    );
  });

  it('RCV-T09 TC1 shows two lines with 3 and 2 packages, five in all, and no pass before issue', async () => {
    const expectedReceiptId = await submittedReceipt(2);

    const sheet = await readGatePassSheet(reader(), expectedReceiptId);

    expect(gatePassSheetSchema.safeParse(sheet).success).toBe(true);
    expect(sheet.lines.map((line) => [line.lineNumber, line.packageCount, line.lotCode])).toEqual([
      [1, 3, 'LOT-A'],
      [2, 2, null],
    ]);
    expect(sheet.lines.map((line) => line.quantity)).toEqual([
      { value: '10', unit: 'EA' },
      { value: '5', unit: 'KG' },
    ]);
    expect(sheet.lines[0]?.purchaseOrder.number).toMatch(/^PO-/);
    expect(sheet.packageCount).toBe(5);
    expect(sheet.gatePass).toBeNull();
    expect(sheet.expectedReceipt).toMatchObject({
      id: expectedReceiptId,
      status: 'submitted',
    });
  });

  it('RCV-T09 TC2 gives the same sheet with the pass by expected receipt and by its code in capitals', async () => {
    const expectedReceiptId = await submittedReceipt(2);
    const issued = await issuePass(expectedReceiptId);

    const byReceipt = await readGatePassSheet(reader(), expectedReceiptId);
    const byCode = await readGatePassByCode(reader(), issued.passCode.toUpperCase());

    expect(byCode).toEqual(byReceipt);
    expect(byReceipt.gatePass).toMatchObject({
      gatePassId: issued.gatePassId,
      number: issued.number,
      passCode: issued.passCode,
      vehicleRef: 'VEH-0001',
      driverName: 'Sample Driver',
      sealRef: null,
      issuedBy: { kind: 'buyer', id: home().user.id },
    });
  });

  it('RCV-T09 TC3 does not find an unknown code, a code of another tenant, or a pass outside the caller scope', async () => {
    const expectedReceiptId = await submittedReceipt(2);
    const issued = await issuePass(expectedReceiptId);
    const otherBranch = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    const unknownCode = `gp-${randomUUID()}`;

    await expect(readGatePassByCode(reader(), unknownCode)).rejects.toMatchObject({
      code: 'WRITE-002',
      status: 404,
    });
    for (const outsider of [otherBranch, otherTenant.users.corporate]) {
      await expect(
        readGatePassByCode(readerFor(outsider, directory), issued.passCode),
      ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
      await expect(
        readGatePassSheet(readerFor(outsider, directory), expectedReceiptId),
      ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
    }
  });

  it('RCV-T09 TC4 reads a sheet of two lines in as many statements as a sheet of one', async () => {
    const single = await submittedReceipt(1);
    const double = await submittedReceipt(2);
    await issuePass(single);
    await issuePass(double);

    const statementsFor = (id: string) =>
      selectsRunBy((db) => readGatePassSheet({ ...reader(), db }, id));

    expect(await statementsFor(double)).toBe(await statementsFor(single));
  });
});
