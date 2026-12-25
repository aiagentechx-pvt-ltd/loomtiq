import { tooLarge, workbookLimits } from './workbook-limits';
import { listParts, unpack, writeZip } from './zip';

const LESS_THAN = 0x3c;
const SLASH = 0x2f;
const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;

/** The parts that hold the values of the cells. An import has no use for pictures, notes or themes. */
const NEEDED_PART =
  /^\/?(xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/sheet\d+\.xml))$/;

const SHEET_LIST_PARTS = new Set(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels']);

interface XmlSize {
  readonly elements: number;
  readonly lineBreaks: number;
}

/** Counts what a part of XML holds, and refuses a part with too long an element. */
function measureXml(part: Buffer): XmlSize {
  let elements = 0;
  let lineBreaks = 0;
  let tagStart = 0;
  for (let at = 0; at < part.length; at += 1) {
    const byte = part[at];
    if (byte === TAB || byte === LINE_FEED || byte === CARRIAGE_RETURN) lineBreaks += 1;
    if (at - tagStart > workbookLimits.elementBytes) {
      throw tooLarge(`${workbookLimits.elementBytes} bytes in one element`);
    }
    if (byte !== LESS_THAN) continue;
    tagStart = at;
    if (part[at + 1] !== SLASH) elements += 1;
  }
  return { elements, lineBreaks };
}

/**
 * Returns the workbook with only the parts that an import needs. Refuses a workbook in which these are
 * larger than the limits. exceljs unpacks every part as a whole and has no limits, so the parts are
 * unpacked here first, and exceljs gets a new file with only what was checked.
 */
export async function keepNeededParts(file: Buffer): Promise<Buffer> {
  const packedParts = listParts(file);
  if (packedParts.length > workbookLimits.parts) throw tooLarge(`${workbookLimits.parts} parts`);

  const neededParts = new Map<string, Buffer>();
  let unpackedBytes = 0;
  let elements = 0;
  let lineBreaks = 0;
  for (const part of packedParts) {
    const [, name] = NEEDED_PART.exec(part.name) ?? [];
    if (!name) continue;
    const unpacked = await unpack(part, workbookLimits.unpackedBytes - unpackedBytes);
    if (!unpacked) throw tooLarge(`${workbookLimits.unpackedBytes} bytes once unpacked`);
    if (SHEET_LIST_PARTS.has(name) && unpacked.length > workbookLimits.sheetListBytes) {
      throw tooLarge(`${workbookLimits.sheetListBytes} bytes in its list of sheets`);
    }
    const size = measureXml(unpacked);
    unpackedBytes += unpacked.length;
    elements += size.elements;
    lineBreaks += size.lineBreaks;
    if (elements > workbookLimits.elements) throw tooLarge(`${workbookLimits.elements} elements`);
    if (lineBreaks > workbookLimits.lineBreaks) {
      throw tooLarge(`${workbookLimits.lineBreaks} tabs and line breaks`);
    }
    neededParts.set(name, unpacked);
  }
  return writeZip(neededParts);
}
