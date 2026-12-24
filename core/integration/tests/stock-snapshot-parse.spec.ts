import {
  integrationOperationLimits,
  inventoryReadLimits,
  itemMasterLimits,
} from '@loomtiq/contracts';
import { Workbook, type CellValue } from 'exceljs';
import { parseStockFile } from '../application/stock-snapshot-parse';

const HEADINGS = 'Item code,Location code,Quantity,Unit';
const csv = (...lines: string[]) => new TextEncoder().encode([HEADINGS, ...lines].join('\n'));

const QUANTITY_TOO_LARGE = '1'.padEnd(inventoryReadLimits.integerDigits + 1, '0');

async function workbook(...rows: CellValue[][]): Promise<Uint8Array> {
  const book = new Workbook();
  book.addWorksheet('Stock').addRows([HEADINGS.split(','), ...rows]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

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
    expect(await parseStockFile(await workbook(['ITEM-1', 'LOC-1', 9.5, 'KGM']))).toEqual({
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
    {
      name: 'a blank item code',
      code: 'required',
      reason: 'is required',
      line: ',LOC-1,1,KGM',
      field: 'itemCode',
      value: '',
    },
    {
      name: 'a blank unit',
      code: 'required',
      reason: 'is required',
      line: 'ITEM-1,LOC-1,1,',
      field: 'unit',
      value: '',
    },
    {
      name: 'a word for a quantity',
      code: 'invalid',
      reason: 'not a number',
      line: 'ITEM-1,LOC-1,ten,KGM',
      field: 'quantity',
      value: 'ten',
    },
    {
      name: 'a quantity below zero',
      code: 'invalid',
      reason: 'below zero',
      line: 'ITEM-1,LOC-1,-1,KGM',
      field: 'quantity',
      value: '-1',
    },
    {
      name: 'a quantity too large to keep',
      code: 'invalid',
      reason: `${inventoryReadLimits.integerDigits} digits`,
      line: `ITEM-1,LOC-1,${QUANTITY_TOO_LARGE},KGM`,
      field: 'quantity',
      value: QUANTITY_TOO_LARGE,
    },
    {
      name: 'more decimals than the unit allows',
      code: 'invalid',
      reason: 'more decimals',
      line: 'ITEM-1,LOC-1,1.5,NAR',
      field: 'quantity',
      value: '1.5',
    },
    {
      name: 'an unknown unit',
      code: 'invalid',
      reason: 'not known',
      line: 'ITEM-1,LOC-1,1.5,ZZ',
      field: 'unit',
      value: 'ZZ',
    },
    {
      name: 'an item code too long',
      code: 'invalid',
      reason: `at most ${itemMasterLimits.codeLength}`,
      line: `${'A'.repeat(itemMasterLimits.codeLength + 1)},LOC-1,1,KGM`,
      field: 'itemCode',
      value: 'A'.repeat(itemMasterLimits.codeLength + 1),
    },
    {
      name: 'a code with a character that cannot be stored',
      code: 'invalid',
      reason: 'cannot be shown',
      line: 'ITEM-1,LOC\u00001,1,KGM',
      field: 'locationCode',
      value: 'LOC\u00001',
    },
  ])(
    '#499 TC1 names the row, field and value of $name',
    async ({ line, field, value, code, reason }) => {
      const file = await parseStockFile(csv('ITEM-9,LOC-9,1,KGM', line));

      expect(file.rows).toHaveLength(1);
      expect(file.issues).toEqual([
        {
          rowNumber: 3,
          field,
          code,
          message: expect.stringMatching(new RegExp(`^Row 3.*${reason}`)) as string,
          value,
        },
      ]);
    },
  );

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
      expect.objectContaining({
        code: 'stock_snapshot_too_large',
        value: String(integrationOperationLimits.snapshotRowsMax + 1),
        message: expect.stringContaining(
          `At most ${integrationOperationLimits.snapshotRowsMax}`,
        ) as string,
      }),
    ]);
  });

  it.each<{ name: string; code: CellValue; reason: string; value: string | null }>([
    {
      name: 'a date',
      code: new Date('2026-12-01T00:00:00Z'),
      reason: 'into a date',
      value: '2026-12-01',
    },
    {
      name: 'a date with a time',
      code: new Date('1899-12-30T10:30:00Z'),
      reason: 'into a date',
      value: '1899-12-30T10:30:00.000Z',
    },
    {
      name: 'a formula error',
      code: { formula: 'NA()', result: { error: '#N/A' } },
      reason: 'formula that gives no code',
      value: '#N/A',
    },
    {
      name: 'a formula with an empty result',
      code: { formula: '""', result: '' },
      reason: 'Item code is required',
      value: null,
    },
    {
      name: 'a value the reader does not know',
      code: '[object Object]',
      reason: 'formula that gives no code',
      value: '[object Object]',
    },
  ])(
    '#499 TC1 names an item code that is $name in the workbook',
    async ({ code, reason, value }) => {
      const file = await parseStockFile(await workbook([code, 'LOC-1', 1, 'KGM']));

      expect(file.rows).toEqual([]);
      expect(file.issues).toEqual([
        expect.objectContaining({
          rowNumber: 2,
          field: 'itemCode',
          value,
          message: expect.stringContaining(reason) as string,
        }),
      ]);
    },
  );

  it.each<{ name: string; code: CellValue }>([
    { name: 'formula errors', code: '#N/A' },
    { name: 'dates', code: new Date('2026-12-01T00:00:00Z') },
  ])('#499 TC1 does not call two equal $name a repeated item', async ({ code: cell }) => {
    const { issues } = await parseStockFile(
      await workbook([cell, 'LOC-1', 1, 'KGM'], [cell, 'LOC-1', 2, 'KGM']),
    );

    expect(issues.map(({ rowNumber, code }) => ({ rowNumber, code }))).toEqual([
      { rowNumber: 2, code: 'invalid' },
      { rowNumber: 3, code: 'invalid' },
    ]);
  });

  it.each([
    { name: 'an empty file', bytes: new Uint8Array() },
    { name: 'a CSV that is not in UTF-8', bytes: new Uint8Array([...csv('M'), 0xdc]) },
    { name: 'a damaged workbook', bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]) },
  ])('#499 TC1 refuses $name', async ({ bytes }) => {
    await expect(parseStockFile(bytes)).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'file' }],
    });
  });
});
