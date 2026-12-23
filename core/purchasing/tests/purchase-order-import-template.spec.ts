import { writeXlsx } from '@loomtiq/migration';
import {
  buildPurchaseOrderImportTemplateFile,
  purchaseOrderImportTemplateContentType,
} from '../application/purchase-order-import-template';

describe('the purchase order import template workbook', () => {
  // The workbook library loads on first use, and a cold load is slow on a busy machine. Load it
  // here, under the hook's timeout, so no test's own timeout carries it.
  beforeAll(async () => {
    await writeXlsx([{ name: 'Warm-up', headers: ['Item code'], rows: [] }]);
  });

  it('#287 TC1 names the download and uses the spreadsheet content type', async () => {
    const file = await buildPurchaseOrderImportTemplateFile();
    expect(file).toMatchObject({
      name: 'purchase-order-import.xlsx',
      contentType: purchaseOrderImportTemplateContentType,
    });
    expect(file.body.byteLength).toBeGreaterThan(0);
  }, 30_000);
});
