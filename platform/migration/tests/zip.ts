import { crc32, deflateRawSync } from 'node:zlib';

/** Writes a zip file with these parts, by name, for workbooks that exceljs cannot write. */
export function zip(parts: Record<string, string | Buffer>): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const packed = deflateRawSync(bytes);
    // The fields that both records of a part share: method, time, checksum, sizes and name length.
    const sizes = Buffer.alloc(20);
    sizes.writeUInt16LE(8, 0); // deflated
    sizes.writeUInt32LE(crc32(bytes), 6);
    sizes.writeUInt32LE(packed.length, 10);
    sizes.writeUInt32LE(bytes.length, 14);
    sizes.writeUInt16LE(name.length, 18);
    // The rest of the directory entry. Only the place of the part, at 12, is not zero.
    const place = Buffer.alloc(16);
    place.writeUInt32LE(offset, 12);
    const file = Buffer.concat([
      Buffer.from('PK\x03\x04\x14\0\0\0', 'latin1'),
      sizes,
      Buffer.alloc(2),
      Buffer.from(name),
      packed,
    ]);
    files.push(file);
    directory.push(
      Buffer.from('PK\x01\x02\x14\0\x14\0\0\0', 'latin1'),
      sizes,
      place,
      Buffer.from(name),
    );
    offset += file.length;
  }
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}

const relationships = (type: string, target: string) =>
  `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;

/** Writes a workbook whose only sheet has this XML inside its `worksheet` element. */
export function workbookWithSheet(
  sheet: string,
  otherParts: Record<string, string | Buffer> = {},
): Buffer {
  return zip({
    '_rels/.rels': relationships('officeDocument', 'xl/workbook.xml'),
    'xl/_rels/workbook.xml.rels': relationships('worksheet', 'worksheets/sheet1.xml'),
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Items" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/worksheets/sheet1.xml': `<worksheet>${sheet}</worksheet>`,
    ...otherParts,
  });
}
