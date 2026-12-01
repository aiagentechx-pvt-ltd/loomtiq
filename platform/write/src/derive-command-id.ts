import { createHash } from 'node:crypto';

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_BYTES = 16;
const VERSION_BYTE = 6;
const VARIANT_BYTE = 8;
const VERSION_SEVEN_BITS = 0x70;
const VARIANT_BITS = 0x80;

/**
 * A UUIDv7-shaped id that is the same every time for one source id and purpose.
 * A command that runs another command inside its transaction uses it, so a retry
 * sends the nested command the same id. It is not time-ordered: do not sort by it.
 */
export function deriveCommandId(sourceCommandId: string, purpose: string): string {
  if (!UUID_SHAPE.test(sourceCommandId)) {
    throw new RangeError(`The source command id "${sourceCommandId}" is not a UUID.`);
  }
  if (purpose.trim().length === 0) {
    throw new RangeError(`The purpose "${purpose}" of a derived command id must not be blank.`);
  }
  const bytes = createHash('sha256')
    .update(`${sourceCommandId}\n${purpose}`)
    .digest()
    .subarray(0, ID_BYTES);
  bytes[VERSION_BYTE] = (bytes[VERSION_BYTE] & 0x0f) | VERSION_SEVEN_BITS;
  bytes[VARIANT_BYTE] = (bytes[VARIANT_BYTE] & 0x3f) | VARIANT_BITS;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
