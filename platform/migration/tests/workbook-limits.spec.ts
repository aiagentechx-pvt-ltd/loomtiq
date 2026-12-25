import { randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import { createXlsxParser, parseCsv } from '../src';
import { workbookLimits } from '../src/workbook-limits';
import { workbookWithSheet, zip } from './zip';

/** Places of two fields in an entry of the directory of a zip file. */
const PACKED_SIZE = 20;
const HEADER_OFFSET = 42;

const headerRow =
  '<row r="1"><c r="A1" t="str"><v>Code</v></c><c r="B1" t="str"><v>Qty</v></c></row>';
const itemRow = '<row r="2"><c r="A2" t="str"><v>YARN-C</v></c><c r="B2"><v>5</v></c></row>';
const itemRows = `<sheetData>${headerRow}${itemRow}</sheetData>`;

const parse = (bytes: Uint8Array) => createXlsxParser().parse(bytes);

/** Builds a sheet with exceljs, and reads the workbook back. */
async function parseSheet(build: (sheet: ExcelJS.Worksheet) => void) {
  const workbook = new ExcelJS.Workbook();
  build(workbook.addWorksheet('Items'));
  return parse(new Uint8Array(await workbook.xlsx.writeBuffer()));
}

describe('limits of a workbook', () => {
  it('#1662 TC1 refuses a workbook above the limit for unpacked data', async () => {
    const notes = ' '.repeat(workbookLimits.unpackedBytes);
    await expect(
      parse(workbookWithSheet(itemRows, { 'xl/sharedStrings.xml': notes })),
    ).rejects.toThrow('bytes once unpacked');
  });

  it('#1662 TC1 refuses a workbook above the limit for elements', async () => {
    const notes = '<n/>'.repeat(workbookLimits.elements);
    await expect(
      parse(workbookWithSheet(itemRows, { 'xl/sharedStrings.xml': notes })),
    ).rejects.toThrow('1500000 elements');
  });

  it('#1662 TC1 refuses a workbook above the limit for parts', async () => {
    const pictures = Array.from({ length: workbookLimits.parts }, (_, i) => [
      `xl/media/image${i}.png`,
      '',
    ]);
    await expect(parse(workbookWithSheet(itemRows, Object.fromEntries(pictures)))).rejects.toThrow(
      '2000 parts',
    );
  });

  it.each([
    ['is cut off', 'it has no list of parts', (file: Buffer) => file.subarray(0, -1)],
    [
      'has bytes in front of it',
      'its list of parts is not where the file says',
      (file: Buffer) => Buffer.concat([Buffer.from('note'), file]),
    ],
  ])('#1662 TC1 refuses a workbook that %s', async (_fault, reason, damage) => {
    await expect(parse(damage(workbookWithSheet(itemRows)))).rejects.toThrow(reason);
  });

  it('#1662 TC1 refuses a workbook with a part that cannot be unpacked', async () => {
    const file = workbookWithSheet(itemRows);
    const partStart = file.indexOf('xl/workbook.xml') + 'xl/workbook.xml'.length;
    file.fill(0xff, partStart, partStart + 20);
    await expect(parse(file)).rejects.toThrow('not a readable .xlsx workbook');
  });

  it('#1662 TC2 refuses merged ranges above the limit for cells', async () => {
    const merged = `<mergeCells><mergeCell ref="A3:A${workbookLimits.cells + 3}"/></mergeCells>`;
    await expect(parse(workbookWithSheet(itemRows + merged))).rejects.toThrow('1000000 cells');
  });

  it('#1662 TC2 refuses rows that together span more cells than the limit', async () => {
    const rowCount = Math.ceil(workbookLimits.cells / workbookLimits.columnNumber);
    const rows = Array.from(
      { length: rowCount },
      (_, i) => `<row r="${i + 1}"><c r="XFD${i + 1}"><v>1</v></c></row>`,
    );
    await expect(
      parse(workbookWithSheet(`<sheetData>${rows.join('')}</sheetData>`)),
    ).rejects.toThrow('1000000 cells');
  });

  it('#1662 TC2 refuses a row below the last row of a sheet', async () => {
    const row = `<sheetData><row r="${workbookLimits.rowNumber + 1}"/></sheetData>`;
    await expect(parse(workbookWithSheet(row))).rejects.toThrow('1048576 rows');
  });

  it('#1662 TC1 refuses an element longer than the limit', async () => {
    const notes = `<notes>${'x'.repeat(workbookLimits.elementBytes)}</notes>`;
    await expect(
      parse(workbookWithSheet(itemRows, { 'xl/sharedStrings.xml': notes })),
    ).rejects.toThrow('bytes in one element');
  });

  it('#1662 TC1 refuses a workbook above the limit for line breaks', async () => {
    const lines = '\n'.repeat(200_000);
    const notes = `<n>${lines}</n>`.repeat(workbookLimits.lineBreaks / lines.length + 1);
    await expect(
      parse(workbookWithSheet(itemRows, { 'xl/sharedStrings.xml': notes })),
    ).rejects.toThrow('line breaks');
  });

  it.each(['xl/media/image1.svg', 'xl/media/xl/worksheets/sheet1.xml', 'docProps/notes.xml'])(
    '#1662 TC4 reads a workbook whatever its part %s holds',
    async (name) => {
      const file = workbookWithSheet(itemRows, {
        [name]: '<a/>'.repeat(workbookLimits.elements + 1),
      });
      expect((await parse(file)).rows).toEqual([{ rowNumber: 2, cells: ['YARN-C', 5] }]);
    },
  );

  it('#1662 TC2 refuses a row that the sheet lists too often', async () => {
    // exceljs lists the row again at each closing tag that it does not know.
    const cells = '<c r="A1"/><end/>'.repeat(2_000);
    const row = `<sheetData><row r="1">${cells}</row></sheetData>`;
    await expect(parse(workbookWithSheet(row))).rejects.toThrow('1000000 cells');
  });

  it('#1662 TC3 reads a sheet whose drawing links to an unknown target', async () => {
    const target = 'a'.repeat(200_000);
    const file = workbookWithSheet(itemRows, {
      'xl/drawings/drawing1.xml':
        '<xdr:wsDr><xdr:oneCellAnchor><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic></xdr:oneCellAnchor></xdr:wsDr>',
      'xl/drawings/_rels/drawing1.xml.rels': `<Relationships><Relationship Id="rId1" Target="${target}"/></Relationships>`,
    });
    expect((await parse(file)).rows).toHaveLength(1);
  });

  it('#1662 TC1 refuses a workbook whose list of sheets is above its limit', async () => {
    const names = '<definedName name="Codes">Items!$A$1</definedName>'.repeat(50_000);
    const file = workbookWithSheet(itemRows, {
      'xl/workbook.xml': `<workbook><definedNames>${names}</definedNames></workbook>`,
    });
    await expect(parse(file)).rejects.toThrow('bytes in its list of sheets');
  });

  it('#1662 TC1 refuses a workbook whose parts overlap', async () => {
    const file = workbookWithSheet(itemRows, { 'a.bin': randomBytes(5_000), 'b.bin': 'b' });
    const directoryStart = file.lastIndexOf('PK\x01\x02', file.lastIndexOf('a.bin'));
    const secondEntry = file.indexOf('PK\x01\x02', directoryStart + 1);
    file.copy(
      file,
      secondEntry + PACKED_SIZE,
      directoryStart + PACKED_SIZE,
      directoryStart + PACKED_SIZE + 4,
    );
    file.copy(
      file,
      secondEntry + HEADER_OFFSET,
      directoryStart + HEADER_OFFSET,
      directoryStart + HEADER_OFFSET + 4,
    );
    await expect(parse(file)).rejects.toThrow('its parts overlap');
  });

  it('#1662 TC1 reads a workbook with an empty part', async () => {
    const file = workbookWithSheet(itemRows, { 'xl/media/image1.png': '' });
    expect((await parse(file)).rows).toHaveLength(1);
  });

  it.each(['A3:XFE3', `A3:A${workbookLimits.rowNumber + 1}`])(
    '#1662 TC2 refuses the merged range %s, which lies outside a sheet',
    async (range) => {
      const merged = `<mergeCells><mergeCell ref="${range}"/></mergeCells>`;
      await expect(parse(workbookWithSheet(itemRows + merged))).rejects.toThrow(
        'lies outside a sheet',
      );
    },
  );

  it('#1662 TC2 refuses more text than the limit, also when cells share it', async () => {
    const sharedText = 'x'.repeat(200_000);
    const rows = Array.from({ length: 200 }, (_, i) => i + 1).map(
      (row) => `<row r="${row}"><c r="A${row}" t="s"><v>0</v></c></row>`,
    );
    const file = workbookWithSheet(`<sheetData>${rows.join('')}</sheetData>`, {
      'xl/sharedStrings.xml': `<sst><si><t>${sharedText}</t></si></sst>`,
    });
    await expect(parse(file)).rejects.toThrow('characters');
  });

  it('#1662 TC2 refuses a list of more sheets than the limit', async () => {
    const sheets = '<sheet name="Items" sheetId="1" r:id="rId1"/>'.repeat(workbookLimits.parts + 1);
    const file = workbookWithSheet(itemRows, {
      'xl/workbook.xml': `<workbook><sheets>${sheets}</sheets></workbook>`,
    });
    await expect(parse(file)).rejects.toThrow('2000 sheets');
  });

  it('#1662 TC3 reads a sheet whatever its number is', async () => {
    const file = workbookWithSheet(itemRows, {
      'xl/workbook.xml':
        '<workbook><sheets><sheet name="Items" sheetId="70000000" r:id="rId1"/></sheets></workbook>',
    });
    expect((await createXlsxParser().parse(file, { sheet: 'Items' })).rows).toHaveLength(1);
  });

  it('#1662 TC4 names the column of a value without a heading', async () => {
    const row = '<row r="2"><c r="A2"><v>1</v></c><c r="C2"><v>3</v></c></row>';
    await expect(
      parse(workbookWithSheet(`<sheetData>${headerRow}${row}</sheetData>`)),
    ).rejects.toThrow('Header in column 3 is blank');
  });

  it('#1662 TC2 refuses a cell without a valid address', async () => {
    const row = '<sheetData><row r="1"><c r="1A"><v>1</v></c></row></sheetData>';
    await expect(parse(workbookWithSheet(row))).rejects.toThrow('address "1A"');
  });

  it('#1662 TC2 refuses a table whose rows and columns are together too many', () => {
    const headers = Array.from({ length: 1_001 }, (_, i) => `H${i}`).join(',');
    expect(() => parseCsv(`${headers}\n${'x\n'.repeat(5_000)}`)).toThrow(
      '5000 rows of 1001 columns',
    );
  });

  it('#1662 TC3 refuses a number format longer than Excel accepts', async () => {
    const formatCode = '0'.repeat(workbookLimits.numberFormatLength + 1);
    const styles = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="${formatCode}"/></numFmts></styleSheet>`;
    await expect(parse(workbookWithSheet(itemRows, { 'xl/styles.xml': styles }))).rejects.toThrow(
      '255 characters',
    );
  });

  it.each([
    ['[$-409]yyyy-mm-dd', new Date(Date.UTC(2025, 3, 1))],
    ['[Red]0.00', 45_748],
    ['0[', 45_748],
  ])(
    '#1662 TC3 reads a number with the format %s as the value the sheet shows',
    async (formatCode, expected) => {
      const styles = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="${formatCode}"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`;
      const row = '<row r="2"><c r="A2" s="1"><v>45748</v></c></row>';
      const file = workbookWithSheet(`<sheetData>${headerRow}${row}</sheetData>`, {
        'xl/styles.xml': styles,
      });
      expect((await parse(file)).rows[0]?.cells).toEqual([expected, null]);
    },
  );

  it('#1662 TC3 reads a sheet with settings for whole columns', async () => {
    const wholeColumn = `A1:A${workbookLimits.rowNumber}`;
    const file = workbookWithSheet(
      `<cols><col min="1" max="16384" width="9"/></cols>${itemRows}` +
        `<dataValidations><dataValidation type="list" sqref="${wholeColumn}"><formula1>"a"</formula1></dataValidation></dataValidations>` +
        '<hyperlinks><hyperlink ref="A2" r:id="rId1"/></hyperlinks><drawing r:id="rId2"/>',
      {
        'xl/workbook.xml':
          '<workbook><sheets><sheet name="Items" sheetId="1" r:id="rId1"/></sheets>' +
          `<definedNames><definedName name="Codes">Items!$A$1:$A$${workbookLimits.rowNumber}</definedName></definedNames></workbook>`,
      },
    );
    expect((await parse(file)).rows).toEqual([{ rowNumber: 2, cells: ['YARN-C', 5] }]);
  });

  it('#1662 TC4 gives every cell of a merged range the value of its first cell', async () => {
    const table = await parseSheet((sheet) => {
      sheet.addRow(['Order', 'Code', 'Opened']);
      sheet.addRow(['PO-1', 'YARN-C', new Date(Date.UTC(2025, 3, 1))]);
      sheet.addRow([null, 'YARN-P', null]);
      sheet.mergeCells('A2:A4');
      sheet.mergeCells('C2:C3');
    });
    expect(table.rows).toEqual([
      { rowNumber: 2, cells: ['PO-1', 'YARN-C', new Date(Date.UTC(2025, 3, 1))] },
      { rowNumber: 3, cells: ['PO-1', 'YARN-P', new Date(Date.UTC(2025, 3, 1))] },
      { rowNumber: 4, cells: ['PO-1', null, null] },
    ]);
  });

  it('#1662 TC4 reads the merged ranges of the sheet it is asked for', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Notes').mergeCells('A1:B9');
    const sheet = workbook.addWorksheet('Items');
    sheet.addRows([
      ['Code', 'Name', 'Qty'],
      ['YARN-C', null, 5],
    ]);
    sheet.mergeCells('A2:B2');
    const table = await createXlsxParser().parse(
      new Uint8Array(await workbook.xlsx.writeBuffer()),
      { sheet: 'Items' },
    );
    expect(table.rows).toEqual([{ rowNumber: 2, cells: ['YARN-C', 'YARN-C', 5] }]);
  });

  it('#1662 TC4 reads a formatted text that several cells share', async () => {
    const shared = '<c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>0</v></c>';
    const file = workbookWithSheet(
      `<sheetData>${headerRow}<row r="2">${shared}</row></sheetData>`,
      {
        'xl/sharedStrings.xml': '<sst><si><r><t>YARN</t></r><r><t>-C</t></r></si></sst>',
      },
    );
    expect((await parse(file)).rows[0]?.cells).toEqual(['YARN-C', 'YARN-C']);
  });

  it('#1662 TC4 refuses a zip file that is not a workbook', async () => {
    await expect(parse(zip({ 'notes.txt': 'notes' }))).rejects.toThrow(
      'The workbook has no sheets.',
    );
  });
});
