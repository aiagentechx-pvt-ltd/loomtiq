import { AuthErrorCode } from '@loomtiq/auth';
import { packingListTemplateHeaders } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { createXlsxParser } from '@loomtiq/migration';
import { asUser } from '@loomtiq/testing';
import { readPackingListTemplate } from '../../application/packing-list-template';
import { database, Directory, home, optionsFor, readerFor } from './command-fixture';
import { insertOrder, insertOrderLine } from './purchasing-fixtures';

const directory = new Directory();
let orderCount = 0;
const supplierId = directory.add('SUP-T');
const itemA = directory.add('ITEM-A');
const itemFormula = directory.add('=SUM(A1)');
const at = () => ({ tenant: home().tenant, branchId: home().branch.id });
const packagesOf = (body: Uint8Array) =>
  createXlsxParser().parse(body, { sheet: 'Packages', headerRow: 3 });

async function openLine(itemId: string, lineNumber: number, orderedUnit = 'MTR') {
  return asUser(database, home().user, async (tx: AppDatabase) => {
    const purchaseOrderId = await insertOrder(tx, at(), {
      supplierId,
      number: `PO-${(orderCount += 1)}`,
    });
    return insertOrderLine(tx, at(), {
      purchaseOrderId,
      itemId,
      lineNumber,
      orderedValue: '10',
      orderedUnit,
    });
  });
}

describe('the packing list template route', () => {
  beforeEach(async () => {
    await database.reset();
    orderCount = 0;
  });

  it('PUR-T10a TC1–TC3 build starter rows, attribute columns and formula-safe codes from open lines', async () => {
    await openLine(itemA, 1);
    await openLine(itemA, 2, 'H87');
    const file = await readPackingListTemplate(readerFor(home().user, directory), { supplierId });
    const packages = await packagesOf(file.body);
    const open = await createXlsxParser().parse(file.body, { sheet: 'Open lines' });
    expect(file.name).toBe('packing-list-SUP-T.xlsx');
    expect(packages.rows).toHaveLength(2);
    expect(packages.headers).toContain('Actual length (MTR)');
    expect(open.rows.map((r) => r.cells.slice(3))).toEqual([
      ['10', 'MTR', '6'],
      ['10', 'H87', '0'],
    ]);
    const plain = await packagesOf(
      (
        await readPackingListTemplate(
          {
            ...readerFor(home().user, directory),
            ports: { ...optionsFor(home(), directory).ports, packageTypes: () => [] },
          },
          { supplierId },
        )
      ).body,
    );
    expect(plain.headers).toEqual(
      Object.values(packingListTemplateHeaders).filter(
        (h) => h !== packingListTemplateHeaders.supplierDocumentNumber,
      ),
    );
    await database.reset();
    orderCount = 0;
    await openLine(itemFormula, 1);
    expect(
      (
        await packagesOf(
          (await readPackingListTemplate(readerFor(home().user, directory), { supplierId })).body,
        )
      ).rows[0]?.cells[2],
    ).toBe("'=SUM(A1)");
  });

  it('PUR-T10a TC4 refuses with no active branch', async () => {
    await expect(
      readPackingListTemplate(
        { ...readerFor(home().user, directory), activeBranchId: null },
        { supplierId },
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
  });
});
