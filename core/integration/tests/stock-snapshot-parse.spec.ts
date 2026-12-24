import { integrationOperationLimits } from '@loomtiq/contracts';
import { parseStockFile } from '../application/stock-snapshot-parse';

const HEADINGS = 'Item code,Location code,Quantity,Unit';
const csv = (...lines: string[]) => new TextEncoder().encode([HEADINGS, ...lines].join('\n'));

describe('parseStockFile', () => {
  it('#499 TC1 reads the rows of a clean CSV file', async () => {
    expect(await parseStockFile(csv('ITEM-1,LOC-1,9.5,KGM', 'ITEM-2,LOC-1,0,kgm'))).toEqual({
      rowCount: 2,
      rows: [
        { rowNumber: 2, itemCode: 'ITEM-1', locationCode: 'LOC-1', quantity: '9.5', unit: 'KGM' },
        { rowNumber: 3, itemCode: 'ITEM-2', locationCode: 'LOC-1', quantity: '0', unit: 'KGM' },
      ],
      issues: [],
    });
  });

  it('#499 TC2 reads an XLSX file, with its numbers as numbers', async () => {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Stock');
    sheet.addRow(HEADINGS.split(','));
    sheet.addRow(['ITEM-1', 'LOC-1', 9.5, 'KGM']);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());

    expect(await parseStockFile(bytes)).toEqual({
      rowCount: 1,
      rows: [
        { rowNumber: 2, itemCode: 'ITEM-1', locationCode: 'LOC-1', quantity: '9.5', unit: 'KGM' },
      ],
      issues: [],
    });
  });

  it('#499 TC1 names each missing heading and reads no rows', async () => {
    const bytes = new TextEncoder().encode('Item code,Quantity\nITEM-1,1');

    expect(await parseStockFile(bytes)).toEqual({
      rowCount: 1,
      rows: [],
      issues: [
        expect.objectContaining({
          rowNumber: 1,
          field: 'locationCode',
          code: 'stock_snapshot_headers_wrong',
        }),
        expect.objectContaining({ field: 'unit' }),
      ],
    });
  });

  it.each([
    { name: 'a blank item code', line: ',LOC-1,1,KGM', field: 'itemCode', value: '' },
    { name: 'a blank unit', line: 'ITEM-1,LOC-1,1,', field: 'unit', value: '' },
    {
      name: 'a word for a quantity',
      line: 'ITEM-1,LOC-1,ten,KGM',
      field: 'quantity',
      value: 'ten',
    },
    { name: 'a quantity below zero', line: 'ITEM-1,LOC-1,-1,KGM', field: 'quantity', value: '-1' },
    {
      name: 'a quantity too large to keep',
      line: 'ITEM-1,LOC-1,100000000000000,KGM',
      field: 'quantity',
      value: '100000000000000',
    },
    {
      name: 'more decimals than the unit allows',
      line: 'ITEM-1,LOC-1,1.5,NAR',
      field: 'quantity',
      value: '1.5',
    },
    { name: 'an unknown unit', line: 'ITEM-1,LOC-1,1.5,ZZ', field: 'unit', value: 'ZZ' },
    {
      name: 'an item code too long',
      line: `${'A'.repeat(41)},LOC-1,1,KGM`,
      field: 'itemCode',
      value: 'A'.repeat(41),
    },
    {
      name: 'a code with a character that cannot be stored',
      line: 'ITEM-1,LOC\u00001,1,KGM',
      field: 'locationCode',
      value: 'LOC\u00001',
    },
  ])('#499 TC1 names the row, field and value of $name', async ({ line, field, value }) => {
    const file = await parseStockFile(csv('ITEM-9,LOC-9,1,KGM', line));

    expect(file.rows).toHaveLength(1);
    expect(file.issues).toEqual([
      {
        rowNumber: 3,
        field,
        code: expect.any(String) as string,
        message: expect.stringContaining('Row 3') as string,
        value,
      },
    ]);
  });

  it('#499 TC1 names a repeated item and location, whatever the case, and the first row', async () => {
    const file = await parseStockFile(
      csv('ITEM-1,LOC-1,1,KGM', 'ITEM-1,LOC-2,1,KGM', 'item-1,loc-1,2,KGM'),
    );

    expect(file.rowCount).toBe(3);
    expect(file.issues).toEqual([
      {
        rowNumber: 4,
        field: 'itemCode',
        code: 'stock_snapshot_row_repeated',
        message: expect.stringContaining('row 2') as string,
        value: 'item-1',
      },
    ]);
  });

  it('#499 TC1 a file with too many rows is one issue', async () => {
    const lines = Array.from(
      { length: integrationOperationLimits.snapshotRowsMax + 1 },
      (_, index) => `ITEM-${index},LOC-1,1,KGM`,
    );

    const { issues } = await parseStockFile(csv(...lines));

    expect(issues).toEqual([
      expect.objectContaining({ code: 'stock_snapshot_too_large', value: '20001' }),
    ]);
  });

  it.each([
    { name: 'an empty file', bytes: new Uint8Array() },
    { name: 'a damaged workbook', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]) },
  ])('#499 TC1 refuses $name', async ({ bytes }) => {
    await expect(parseStockFile(bytes)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'file' }],
    });
  });
});
