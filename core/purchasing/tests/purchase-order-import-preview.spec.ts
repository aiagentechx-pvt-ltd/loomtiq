import { PayloadTooLargeException } from '@nestjs/common';
import { AuthErrorCode } from '@loomtiq/auth';
import { masterPartyLimits, orderImportErrors, orderImportLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { writeXlsx, type MappedRow } from '@loomtiq/migration';
import { ImportFileSizeFilter } from '../api/packing-list-file-size.filter';
import {
  lookupNamedByCodesInChunks,
  orderImportPreviewOf,
  previewPurchaseOrderImport,
} from '../application/purchase-order-import-preview';
import type { NamedRecord, UnitRecord } from '../application/ports';
import type { PurchasingReadCaller } from '../application/read-support';

const payload = {
  sourceSystemKey: 'oms' as const,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
};
const caller = { activeBranchId: '0199b2a0-7c31-7abc-8def-000000000011' } as PurchasingReadCaller;
const headers = ['Order number', 'Order date', 'Supplier', 'Item code', 'Quantity', 'Unit'];

const named = (code: string, active = true): NamedRecord => ({
  id: '0199b2a0-7c31-7abc-8def-000000000021',
  code,
  name: code,
  active,
});
const unit = (code: string, decimals: number): UnitRecord => ({
  code,
  standardCode: code,
  decimals,
  active: true,
});

/** The unit list of a branch without a connection. */
const unitsOf = (...listed: UnitRecord[]) => {
  const units = new Map(listed.map((record) => [record.code, record]));
  return { listedUnits: units, entryUnits: units };
};

const readyRow = (overrides: Record<string, string> = {}): MappedRow => ({
  rowNumber: 2,
  values: {
    orderNumber: 'PO-1',
    orderDate: '2026-12-01',
    supplierCode: 'SUP-A',
    currency: 'USD',
    itemCode: 'ITEM-1',
    quantity: '10',
    unit: 'EA',
    ...overrides,
  },
  issues: [],
});

describe('purchase order import preview', () => {
  it('#288 TC2 refuses rows when only the supplier differs; case-insensitive equal codes do not', () => {
    const refused = orderImportPreviewOf({
      headers,
      mapped: [
        readyRow({ supplierCode: 'SUP-A' }),
        { ...readyRow({ supplierCode: 'SUP-B', itemCode: 'ITEM-2' }), rowNumber: 3 },
      ],
      suppliers: [named('SUP-A'), named('SUP-B')],
      items: [named('ITEM-1'), named('ITEM-2')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(refused.orders[0]).toEqual(
      expect.objectContaining({ orderNumber: 'PO-1', outcome: 'refused', lineCount: 2 }),
    );
    expect(
      refused.rows.every((row) => row.issues[0]?.code === orderImportErrors.headerDiffers.code),
    ).toBe(true);

    const sameSupplier = orderImportPreviewOf({
      headers,
      mapped: [
        readyRow({ supplierCode: 'SUP-A' }),
        { ...readyRow({ supplierCode: 'sup-a', itemCode: 'ITEM-2' }), rowNumber: 3 },
      ],
      suppliers: [named('SUP-A')],
      items: [named('ITEM-1'), named('ITEM-2')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(sameSupplier.orders[0]?.outcome).toBe('new');
    expect(sameSupplier.readyCount).toBe(2);
  });

  it('#288 TC2 leaves a bad date out of order_header_differs so other rows are not refused for it', () => {
    const preview = orderImportPreviewOf({
      headers,
      mapped: [
        readyRow(),
        {
          ...readyRow({ orderDate: 'not-a-date', itemCode: 'ITEM-2' }),
          rowNumber: 3,
          issues: [
            {
              rowNumber: 3,
              field: 'orderDate',
              code: 'invalid',
              message: 'Row 3: Order date is not a date.',
            },
          ],
        },
      ],
      suppliers: [named('SUP-A')],
      items: [named('ITEM-1'), named('ITEM-2')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(preview.rows[0]?.outcome).toBe('ready');
    expect(preview.rows[0]?.issues).toEqual([]);
    expect(preview.rows[1]?.issues.map((issue) => issue.code)).toEqual(['invalid']);
  });

  it("#288 TC3 treats another system's 4500001 as new, not already_arrived", () => {
    const preview = orderImportPreviewOf({
      headers,
      mapped: [readyRow({ orderNumber: '4500001' })],
      suppliers: [named('SUP-A')],
      items: [named('ITEM-1')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(preview.orders[0]).toEqual(
      expect.objectContaining({ orderNumber: '4500001', outcome: 'new', existingOrder: null }),
    );
    expect(preview.alreadyArrivedCount).toBe(0);
  });

  it('#1326 TC4 refuses an order file with two price columns', async () => {
    const fileBytes = await writeXlsx([
      { name: 'Orders', headers: [...headers, 'Unit price', 'Unit Price'], rows: [] },
    ]);

    await expect(previewPurchaseOrderImport(caller, { payload, fileBytes })).rejects.toMatchObject({
      fields: [{ field: 'file', message: expect.stringContaining('"Unit price", "Unit Price"') }],
    });
  });

  it('#1326 TC3 names the headings no order field reads and leaves the row ready', () => {
    const preview = orderImportPreviewOf({
      headers: [...headers, 'UNIT PRICE', 'Expected dat', 'Remarks'],
      mapped: [readyRow({ unitPrice: '2.50' })],
      suppliers: [named('SUP-A')],
      items: [named('ITEM-1')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(preview.unusedHeaders).toEqual(['Expected dat', 'Remarks']);
    expect(preview.readyCount).toBe(1);
  });

  describe('values the import would leave empty', () => {
    const previewOf = (mapped: MappedRow[], optionalHeaders: string[]) =>
      orderImportPreviewOf({
        headers: [...headers, ...optionalHeaders],
        mapped,
        suppliers: [named('SUP-A')],
        items: [named('ITEM-1')],
        units: unitsOf(unit('EA', 0)),
        existingByExternalId: new Map(),
      });

    it('#1312 TC1 names the rows without a price or an expected date, and keeps them ready', () => {
      const preview = previewOf(
        [
          readyRow({ unitPrice: '2.50' }),
          { ...readyRow({ expectedDate: '2026-12-20' }), rowNumber: 3 },
          { ...readyRow(), rowNumber: 4 },
        ],
        ['Unit price', 'Expected date'],
      );

      expect(preview.missingValues).toEqual([
        { field: 'unitPrice', rowNumbers: [3, 4] },
        { field: 'expectedDate', rowNumbers: [2, 4] },
      ]);
      expect(preview.readyCount).toBe(3);
    });

    it('#1312 TC1 does not name a price that the row already reports as wrong', () => {
      const wrongPrice = {
        ...readyRow(),
        issues: [{ rowNumber: 2, field: 'unitPrice', code: 'invalid' as const, message: 'Wrong.' }],
      };

      expect(previewOf([wrongPrice], ['Unit price']).missingValues).toEqual([]);
    });

    it('#1312 TC4 names nothing for a column the file does not have', () => {
      expect(previewOf([readyRow()], []).missingValues).toEqual([]);
    });

    it('#1312 TC6 names a row whose price has no currency, also without a currency column', () => {
      const { currency: _currency, ...values } = readyRow({ unitPrice: '2.50' }).values;

      const preview = previewOf([{ rowNumber: 2, values, issues: [] }], ['Unit price']);

      expect(preview.missingValues).toEqual([{ field: 'currency', rowNumbers: [2] }]);
    });
  });

  it('#288 TC4 maps multer LIMIT_FILE_SIZE to order_file_too_large', () => {
    const filter = new ImportFileSizeFilter(orderImportErrors.fileTooLarge);
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    filter.catch(new PayloadTooLargeException('File too large'), {
      switchToHttp: () => ({ getResponse: () => ({ status }) }),
    } as never);
    expect(status).toHaveBeenCalledWith(422);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: orderImportErrors.fileTooLarge.code,
        fields: [{ field: 'file', message: orderImportErrors.fileTooLarge.message }],
      }),
    );
  });

  it('#288 TC4 refuses a file over the byte limit without an active branch check after', async () => {
    await expect(
      previewPurchaseOrderImport(caller, {
        payload,
        fileBytes: new Uint8Array(orderImportLimits.fileBytesMax + 1),
      }),
    ).rejects.toMatchObject({ refusalCode: orderImportErrors.fileTooLarge.code });
  });

  it('#288 TC4 refuses without an active branch', async () => {
    await expect(
      previewPurchaseOrderImport(
        { ...caller, activeBranchId: null },
        { payload, fileBytes: new Uint8Array([1]) },
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
  });

  it('#288 refuses a zero quantity with the cell text from the file', () => {
    const preview = orderImportPreviewOf({
      headers,
      mapped: [readyRow({ quantity: '0.0' })],
      table: {
        headers,
        rows: [
          {
            rowNumber: 2,
            cells: ['PO-1', '2026-12-01', 'SUP-A', 'ITEM-1', '0.00', 'EA'],
          },
        ],
      },
      suppliers: [named('SUP-A')],
      items: [named('ITEM-1')],
      units: unitsOf(unit('EA', 0)),
      existingByExternalId: new Map(),
    });
    expect(preview.rows[0]?.issues[0]).toEqual(
      expect.objectContaining({ code: 'invalid', field: 'quantity', value: '0.00' }),
    );
  });

  it('#288 looks up more than 200 codes in chunks of the master-data limit', async () => {
    const codes = Array.from(
      { length: masterPartyLimits.lookupIdsMax + 3 },
      (_, i) => `CODE-${i + 1}`,
    );
    const callSizes: number[] = [];
    const lookup = async (_tx: AppDatabase, chunk: readonly string[]) => {
      callSizes.push(chunk.length);
      return chunk.map((code) => named(code));
    };
    const found = await lookupNamedByCodesInChunks(lookup, {} as AppDatabase, codes);
    expect(callSizes).toEqual([masterPartyLimits.lookupIdsMax, 3]);
    expect(found).toHaveLength(codes.length);
  });
});
