import {
  buildPurchaseOrderImportTemplateFile,
  purchaseOrderImportTemplateContentType,
} from '../application/purchase-order-import-template';

describe('the purchase order import template workbook', () => {
  it('#287 TC1 names the download and uses the spreadsheet content type', async () => {
    const file = await buildPurchaseOrderImportTemplateFile();
    expect(file).toMatchObject({
      name: 'purchase-order-import.xlsx',
      contentType: purchaseOrderImportTemplateContentType,
    });
    expect(file.body.byteLength).toBeGreaterThan(0);
  }, 30_000);
});
