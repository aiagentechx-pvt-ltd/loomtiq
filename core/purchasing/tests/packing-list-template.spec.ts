import { AuthErrorCode } from '@loomtiq/auth';
import { packingListTemplateHeaders } from '@loomtiq/contracts';
import { createXlsxParser, writeXlsx } from '@loomtiq/migration';
import {
  buildPackingListTemplateFile,
  packingListTemplateContentType,
  readPackingListTemplate,
} from '../application/packing-list-template';
import type { PurchasingReadCaller } from '../application/read-support';
import { fakePackageTypes } from './fake-package-ports';

const line = {
  purchaseOrderNumber: 'PO-1',
  lineNumber: 1,
  itemCode: 'ITEM-A',
  openQuantityValue: '10',
  unit: 'MTR',
  unitDecimals: 6,
};

describe('the packing list template workbook', () => {
  // The workbook library loads on first use, and a cold load is slow on a busy machine. Load it
  // here, under the hook's timeout, so no test's own timeout carries it.
  beforeAll(async () => {
    await writeXlsx([{ name: 'Warm-up', headers: ['Item code'], rows: [] }]);
  });

  it('PUR-T10a TC1–TC3 write starter rows, attribute columns and formula-safe item codes', async () => {
    const two = [
      line,
      {
        ...line,
        purchaseOrderNumber: 'PO-2',
        lineNumber: 2,
        itemCode: 'ITEM-B',
        unit: 'H87',
        unitDecimals: 0,
        openQuantityValue: '4',
      },
    ];
    const file = await buildPackingListTemplateFile('SUP-1', two, fakePackageTypes);
    const packages = await createXlsxParser().parse(file.body, { sheet: 'Packages', headerRow: 3 });
    const open = await createXlsxParser().parse(file.body, { sheet: 'Open lines' });
    expect(file).toMatchObject({
      name: 'packing-list-SUP-1.xlsx',
      contentType: packingListTemplateContentType,
    });
    expect(packages.preamble).toEqual([
      [packingListTemplateHeaders.supplierDocumentNumber],
      ['Document date'],
    ]);
    expect(packages.rows).toHaveLength(2);
    expect(packages.headers.slice(-2)).toEqual(['Actual length (MTR)', 'Dyed on']);
    expect(open.rows.map((r) => r.cells)).toEqual([
      ['PO-1', '1', 'ITEM-A', '10', 'MTR', '6'],
      ['PO-2', '2', 'ITEM-B', '4', 'H87', '0'],
    ]);
    const formula = await createXlsxParser().parse(
      (await buildPackingListTemplateFile('S', [{ ...line, itemCode: '=SUM(A1)' }], [])).body,
      { sheet: 'Packages', headerRow: 3 },
    );
    expect(formula.rows[0]?.cells[2]).toBe("'=SUM(A1)");
    expect(
      (
        await createXlsxParser().parse((await buildPackingListTemplateFile('S', [line], [])).body, {
          sheet: 'Packages',
          headerRow: 3,
        })
      ).headers,
    ).toEqual(
      Object.values(packingListTemplateHeaders).filter(
        (h) => h !== packingListTemplateHeaders.supplierDocumentNumber,
      ),
    );
  }, 30_000);

  it('PUR-T10a TC4 refuses the read without an active branch', async () => {
    await expect(
      readPackingListTemplate({ activeBranchId: null } as PurchasingReadCaller, {
        supplierId: '01900000-0000-7000-8000-000000000001',
      }),
    ).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
  });
});
