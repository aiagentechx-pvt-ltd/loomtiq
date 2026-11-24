import ExcelJS from 'exceljs';
import { createXlsxParser, ImportParseError, parseCsv } from '../src';
import { fixture } from './helpers';

describe('parseCsv', () => {
  it('reads quotes, doubled quotes and embedded newlines', () => {
    const t = parseCsv(fixture('items.csv'));
    expect(t.headers[1]).toBe('Item Name');
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0]?.cells[1]).toBe('Cotton yarn, coarse (carton of 30)');
    expect(t.rows[1]?.cells[1]).toBe('Polyester yarn\n50 kg bag');
    expect(t.rows[2]?.cells[1]).toBe('Widget "live" pack');
    expect(t.rows.map((r) => r.rowNumber)).toEqual([2, 3, 4]);
  });

  it('strips a byte-order mark from bytes and text', () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Code,Name\nA,B\n')]);
    expect(parseCsv(bytes).headers).toEqual(['Code', 'Name']);
    expect(parseCsv('﻿Code,Name\nA,B').headers[0]).toBe('Code');
  });

  it('honours a declared delimiter, CRLF and blank lines', () => {
    const t = parseCsv(fixture('warehouses-semicolon.csv'), { delimiter: ';' });
    expect(t.headers).toEqual(['Code', 'Name', 'Capacity', 'Opened']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]?.cells[2]).toBe('1.250,5');
    expect(parseCsv(fixture('suppliers.tsv'), { delimiter: '\t' }).rows[1]?.cells[1]).toBe('Sunrise Packaging');
  });

  it('pads short rows and keeps row numbers across blank lines', () => {
    const t = parseCsv('A,B,C\n1,2\n\n4,5,6');
    expect(t.rows[0]?.cells).toEqual(['1', '2', null]);
    expect(t.rows[1]?.rowNumber).toBe(4);
  });

  it('rejects broken files', () => {
    expect(() => parseCsv('A,B\n"open,1')).toThrow(ImportParseError);
    expect(() => parseCsv('A,B\n"x"y,1')).toThrow(/closing quote/);
    expect(() => parseCsv('A,A\n1,2')).toThrow(/more than once/);
    expect(() => parseCsv('A,B\n1,2,3')).toThrow(/more values/);
    expect(() => parseCsv('')).toThrow(/empty/);
    expect(() => parseCsv('A', { delimiter: '"' })).toThrow(/delimiter/);
  });
});

describe('createXlsxParser', () => {
  it('reads strings, numbers and dates from the first sheet', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Items');
    ws.addRow(['Item Code', 'Opened', 'Qty']);
    ws.addRow(['YARN-C', new Date(Date.UTC(2025, 3, 1)), 12.5]);
    ws.addRow([]);
    ws.addRow(['YARN-P', 'text date', { formula: 'A1', result: 7 }]);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const t = await createXlsxParser().parse(bytes);
    expect(t.headers).toEqual(['Item Code', 'Opened', 'Qty']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]?.cells[1]).toEqual(new Date(Date.UTC(2025, 3, 1)));
    expect(t.rows[0]?.cells[2]).toBe(12.5);
    expect(t.rows[1]?.cells[2]).toBe(7);
    expect(t.rows[1]?.rowNumber).toBe(4);
  });

  it('rejects a file that is not a workbook and a missing sheet', async () => {
    await expect(createXlsxParser().parse(Buffer.from('not a zip'))).rejects.toThrow(ImportParseError);
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Items').addRow(['A']);
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    await expect(createXlsxParser().parse(bytes, { sheet: 'Nope' })).rejects.toThrow(/not found/);
  });
});
