import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';
import { notReadable } from './workbook-limits';

// The three records of a zip file that say where its parts are. `length` leaves out the names and notes
// after the record. The other numbers are the places of the fields, counted from its first byte.
const DIRECTORY_END = {
  signature: Buffer.from('PK\x05\x06', 'latin1'),
  length: 22,
  volumes: 4,
  partCountHere: 8,
  partCount: 10,
  directorySize: 12,
  directoryOffset: 16,
} as const;
const DIRECTORY_ENTRY = {
  signature: 0x02014b50,
  length: 46,
  method: 10,
  checksum: 16,
  packedSize: 20,
  nameLength: 28,
  extraLength: 30,
  commentLength: 32,
  localHeaderOffset: 42,
} as const;
const LOCAL_HEADER = {
  signature: 0x04034b50,
  length: 30,
  checksum: 14,
  nameLength: 26,
  extraLength: 28,
} as const;

/** The fields that a local header and a directory entry hold in the same order, from `checksum` on. */
const SHARED_FIELDS = {
  length: 14,
  checksum: 0,
  packedSize: 4,
  unpackedSize: 8,
  nameLength: 12,
} as const;

const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;

/** A file inside a zip file, still packed. */
export interface PackedPart {
  readonly name: string;
  readonly method: number;
  readonly bytes: Buffer;
}

/** Finds the bytes of a part from its entry in the directory. */
function packedPart(file: Buffer, entryOffset: number): PackedPart {
  const headerOffset = file.readUInt32LE(entryOffset + DIRECTORY_ENTRY.localHeaderOffset);
  if (
    headerOffset + LOCAL_HEADER.length > file.length ||
    file.readUInt32LE(headerOffset) !== LOCAL_HEADER.signature
  ) {
    throw notReadable(`it has no part at byte ${headerOffset}`);
  }
  const start =
    headerOffset +
    LOCAL_HEADER.length +
    file.readUInt16LE(headerOffset + LOCAL_HEADER.nameLength) +
    file.readUInt16LE(headerOffset + LOCAL_HEADER.extraLength);
  const end = start + file.readUInt32LE(entryOffset + DIRECTORY_ENTRY.packedSize);
  if (end > file.length) throw notReadable(`the part at byte ${headerOffset} is cut off`);
  const nameStart = headerOffset + LOCAL_HEADER.length;
  const nameEnd = nameStart + file.readUInt16LE(headerOffset + LOCAL_HEADER.nameLength);
  return {
    name: file.toString('utf8', nameStart, nameEnd),
    method: file.readUInt16LE(entryOffset + DIRECTORY_ENTRY.method),
    bytes: file.subarray(start, end),
  };
}

/** Returns where the directory starts and ends, and how many parts it lists. */
function findDirectory(file: Buffer): { start: number; end: number; partCount: number } {
  const end = file.lastIndexOf(DIRECTORY_END.signature);
  if (end < 0 || end + DIRECTORY_END.length > file.length) {
    throw notReadable('it has no list of parts');
  }
  const start = file.readUInt32LE(end + DIRECTORY_END.directoryOffset);
  const size = file.readUInt32LE(end + DIRECTORY_END.directorySize);
  const partCount = file.readUInt16LE(end + DIRECTORY_END.partCount);
  const isInOneVolume =
    file.readUInt32LE(end + DIRECTORY_END.volumes) === 0 &&
    file.readUInt16LE(end + DIRECTORY_END.partCountHere) === partCount;
  if (!isInOneVolume || start + size !== end) {
    throw notReadable('its list of parts is not where the file says');
  }
  return { start, end, partCount };
}

/**
 * Lists the parts of a zip file. Refuses a multi-volume or 64-bit zip, which no spreadsheet program
 * writes for a file of this size.
 */
export function listParts(file: Buffer): PackedPart[] {
  const { start, end, partCount } = findDirectory(file);
  const parts: PackedPart[] = [];
  let entryOffset = start;
  while (
    parts.length < partCount &&
    entryOffset + DIRECTORY_ENTRY.length <= end &&
    file.readUInt32LE(entryOffset) === DIRECTORY_ENTRY.signature
  ) {
    parts.push(packedPart(file, entryOffset));
    entryOffset +=
      DIRECTORY_ENTRY.length +
      file.readUInt16LE(entryOffset + DIRECTORY_ENTRY.nameLength) +
      file.readUInt16LE(entryOffset + DIRECTORY_ENTRY.extraLength) +
      file.readUInt16LE(entryOffset + DIRECTORY_ENTRY.commentLength);
  }
  if (entryOffset !== end || parts.length !== partCount) {
    throw notReadable(`its list of parts does not hold ${partCount} parts`);
  }
  const packedBytes = parts.reduce((total, { bytes }) => total + bytes.length, 0);
  if (packedBytes > file.length) throw notReadable('its parts overlap');
  return parts;
}

/** Unpacks a part. Returns null, and stops, as soon as it passes `maxBytes`. */
export async function unpack(
  { method, bytes }: PackedPart,
  maxBytes: number,
): Promise<Buffer | null> {
  if (method === METHOD_STORED || bytes.length === 0) return bytes.length > maxBytes ? null : bytes;
  if (method !== METHOD_DEFLATED) {
    throw notReadable(`it is packed with method ${method}, which is not supported`);
  }
  try {
    // The limit of zlib must be at least 1.
    return await promisify(inflateRaw)(bytes, { maxOutputLength: Math.max(maxBytes, 1) });
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === 'ERR_BUFFER_TOO_LARGE') return null;
    throw notReadable(message);
  }
}

/** Returns the fields that a local header and a directory entry share, from `checksum` on. */
function sharedFields(name: Buffer, bytes: Buffer): Buffer {
  const fields = Buffer.alloc(SHARED_FIELDS.length);
  fields.writeUInt32LE(crc32(bytes), SHARED_FIELDS.checksum);
  fields.writeUInt32LE(bytes.length, SHARED_FIELDS.packedSize);
  fields.writeUInt32LE(bytes.length, SHARED_FIELDS.unpackedSize);
  fields.writeUInt16LE(name.length, SHARED_FIELDS.nameLength);
  return fields;
}

/** Writes a zip file that holds these parts by name, not packed. */
export function writeZip(parts: ReadonlyMap<string, Buffer>): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [partName, bytes] of parts) {
    const name = Buffer.from(partName);
    const fields = sharedFields(name, bytes);
    const localHeader = Buffer.alloc(LOCAL_HEADER.length);
    localHeader.writeUInt32LE(LOCAL_HEADER.signature);
    fields.copy(localHeader, LOCAL_HEADER.checksum);
    files.push(localHeader, name, bytes);

    const entry = Buffer.alloc(DIRECTORY_ENTRY.length);
    entry.writeUInt32LE(DIRECTORY_ENTRY.signature);
    fields.copy(entry, DIRECTORY_ENTRY.checksum);
    entry.writeUInt32LE(offset, DIRECTORY_ENTRY.localHeaderOffset);
    directory.push(entry, name);
    offset += localHeader.length + name.length + bytes.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(DIRECTORY_END.length);
  DIRECTORY_END.signature.copy(end);
  end.writeUInt16LE(parts.size, DIRECTORY_END.partCountHere);
  end.writeUInt16LE(parts.size, DIRECTORY_END.partCount);
  end.writeUInt32LE(directoryBytes.length, DIRECTORY_END.directorySize);
  end.writeUInt32LE(offset, DIRECTORY_END.directoryOffset);
  return Buffer.concat([...files, directoryBytes, end]);
}
