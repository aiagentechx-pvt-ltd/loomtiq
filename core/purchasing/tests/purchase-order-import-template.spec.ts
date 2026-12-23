import { writeXlsx } from '@loomtiq/migration';
import {
  buildPurchaseOrderImportTemplateFile,
  purchaseOrderImportTemplateContentType,
} from '../application/purchase-order-import-template';

describe('the purchase order import template workbook', async () => {
  // The workbook library loads on first use, and a cold load is slow on a busy machine. Load it with the
  // file, so no test's timeout carries it.
  await writeXlsx([{ name: 'Warm-up', headers: ['Item code'], rows: [] }]);

  it('#287 TC1 names the download and uses the spreadsheet content type', async () => {
    const file = await buildPurchaseOrderImportTemplateFile();
    expect(file).toMatchObject({
      name: 'purchase-order-import.xlsx',
      contentType: purchaseOrderImportTemplateContentType,
    });
    expect(file.body.byteLength).toBeGreaterThan(0);
  }, 30_000);
});
