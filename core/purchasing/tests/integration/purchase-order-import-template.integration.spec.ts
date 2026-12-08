import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { orderImportFields, orderImportTemplateHeaders } from '@loomtiq/contracts';
import { createXlsxParser } from '@loomtiq/migration';
import ExcelJS from 'exceljs';
import { PurchasingController } from '../../api/purchasing.controller';
import { readPurchaseOrderImportTemplate } from '../../application/purchase-order-import-template';
import { purchaseOrderSave } from '../../domain/permissions';

const expectedHeaders = orderImportFields.map((field) => orderImportTemplateHeaders[field]);

describe('the purchase order import template route', () => {
  it('#287 TC1 returns an xlsx with the contract headers in order and text columns', async () => {
    const file = await readPurchaseOrderImportTemplate();
    const parsed = await createXlsxParser().parse(file.body, { sheet: 'Orders' });
    expect(parsed.headers).toEqual(expectedHeaders);
    expect(parsed.rows).toEqual([]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(new Uint8Array(file.body).buffer);
    const sheet = workbook.getWorksheet('Orders');
    expect(sheet).toBeDefined();
    for (let column = 1; column <= expectedHeaders.length; column += 1) {
      expect(sheet?.getColumn(column).numFmt).toBe('@');
    }
  });

  it('#287 TC2 refuses without purchasing.purchase-order.save', () => {
    const handler = PurchasingController.prototype.purchaseOrderImportTemplate;
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(
      permissionKey(purchaseOrderSave),
    );
  });
});
