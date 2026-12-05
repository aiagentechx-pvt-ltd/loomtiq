import ExcelJS from 'exceljs';
import { createXlsxParser, writeXlsx } from '../src';

async function readBack(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  // exceljs types ask for their own Buffer type but accept any byte buffer at runtime, as in src/xlsx.ts.
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  return workbook;
}

describe('writeXlsx', () => {
  it('MIG-T01 TC1 writes two sheets that the parser reads back as the same strings', async () => {
    const bytes = await writeXlsx([
      { name: 'Packages', headers: ['Package', 'Net weight'], rows: [['P-1', '12.500'], ['P-2', '0.30000000000000004']] },
      { name: 'Notes', headers: ['Note'], rows: [['  padded'], [null]] },
    ]);
    const packages = await createXlsxParser().parse(bytes, { sheet: 'Packages' });
    expect(packages.headers).toEqual(['Package', 'Net weight']);
    expect(packages.rows.map((row) => row.cells)).toEqual([['P-1', '12.500'], ['P-2', '0.30000000000000004']]);
    const notes = await createXlsxParser().parse(bytes, { sheet: 'Notes' });
    expect(notes.rows[0]?.cells).toEqual(['  padded']);
  });

  it('MIG-T01 TC2 stores formula-like text as text, headers too, and leaves a signed number alone', async () => {
    const bytes = await writeXlsx([{ name: 'S', headers: ['=SUM(A1)', 'Qty'], rows: [['=1+1', '-12.50']] }]);
    const table = await createXlsxParser().parse(bytes);
    expect(table.headers).toEqual(["'=SUM(A1)", 'Qty']);
    expect(table.rows[0]?.cells).toEqual(["'=1+1", '-12.50']);
  });

  it('MIG-T01 TC3 formats the chosen columns as text', async () => {
    const bytes = await writeXlsx([{ name: 'S', headers: ['Code', 'Qty'], rows: [['A', '1.50']], textColumns: [1] }]);
    const sheet = (await readBack(bytes)).getWorksheet('S');
    expect(sheet?.getCell('B2').numFmt).toBe('@');
    expect(sheet?.getCell('B3').numFmt).toBe('@');
    expect(sheet?.getCell('A2').numFmt).not.toBe('@');
    expect(sheet?.getCell('B2').value).toBe('1.50');
  });

  it('a text column outside the headers is refused', async () => {
    await expect(writeXlsx([{ name: 'S', headers: ['Code'], rows: [], textColumns: [1] }])).rejects.toThrow(
      /Sheet "S": text column 1/,
    );
  });

  it('MIG-T01 TC5 reads a header block above the column headers back as the preamble', async () => {
    const bytes = await writeXlsx([
      { name: 'S', headerBlock: [['Document', 'D-9'], ['Date', '2026-12-05']], headers: ['Package', 'Qty'], rows: [['P-1', '1.250']], textColumns: [1] },
    ]);
    const table = await createXlsxParser().parse(bytes, { headerRow: 3 });
    expect(table.preamble).toEqual([['Document', 'D-9'], ['Date', '2026-12-05']]);
    expect(table.headers).toEqual(['Package', 'Qty']);
    expect(table.rows).toEqual([{ rowNumber: 4, cells: ['P-1', '1.250'] }]);
  });

  it('MIG-T01 TC5 reads a header block wider than the column headers', async () => {
    const bytes = await writeXlsx([
      { name: 'S', headerBlock: [['Document', 'D-9', 'Date', '2026-12-05']], headers: ['Package', 'Qty'], rows: [['P-1', '1.250']] },
    ]);
    const table = await createXlsxParser().parse(bytes, { headerRow: 2 });
    expect(table.preamble).toEqual([['Document', 'D-9', 'Date', '2026-12-05']]);
    expect(table.headers).toEqual(['Package', 'Qty']);
    expect(table.rows).toEqual([{ rowNumber: 3, cells: ['P-1', '1.250'] }]);
  });

  it('MIG-T01 TC7 a parse with no header row named is unchanged: no preamble, and an empty sheet says it is empty', async () => {
    const bytes = await writeXlsx([{ name: 'S', headers: ['A'], rows: [['x']] }]);
    const table = await createXlsxParser().parse(bytes);
    expect(table.preamble).toBeUndefined();
    expect(table.headers).toEqual(['A']);
    const empty = await writeXlsx([{ name: 'S', headers: [], rows: [] }]);
    await expect(createXlsxParser().parse(empty)).rejects.toThrow(/The file is empty/);
  });

  it('MIG-T01 TC6 refuses a header row that is not a whole number from 1, or is past the last row, naming it', async () => {
    const bytes = await writeXlsx([{ name: 'S', headers: ['A'], rows: [['x']] }]);
    await expect(createXlsxParser().parse(bytes, { headerRow: 0 })).rejects.toThrow(/not 0/);
    await expect(createXlsxParser().parse(bytes, { headerRow: 1.5 })).rejects.toThrow(/not 1.5/);
    await expect(createXlsxParser().parse(bytes, { headerRow: 9 })).rejects.toThrow(/Header row 9/);
  });

  it('MIG-T01 TC6 refuses a named header row that is empty, rather than taking the next row', async () => {
    const bytes = await writeXlsx([{ name: 'S', headerBlock: [['Document', 'D-9'], [null]], headers: ['A'], rows: [['x']] }]);
    await expect(createXlsxParser().parse(bytes, { headerRow: 2 })).rejects.toThrow(/Header row 2 is empty/);
  });
});
