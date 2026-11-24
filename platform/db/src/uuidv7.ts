import { randomBytes } from 'node:crypto';

const HEX = '0123456789abcdef';
const MAX_TIMESTAMP = 0xffffffffffff;

let lastTimestamp = -1;
let sequence = 0;

function hexByte(value: number): string {
  return HEX[(value >> 4) & 0x0f] + HEX[value & 0x0f];
}

/**
 * RFC 9562 UUIDv7. The timestamp is the caller clock so offline clients can
 * mint ids. Calls in the same millisecond advance a 12-bit counter.
 */
export function uuidv7(timestampMs: number = Date.now()): string {
  if (!Number.isInteger(timestampMs) || timestampMs < 0 || timestampMs > MAX_TIMESTAMP) {
    throw new Error('uuidv7 timestamp must be an integer from 0 through 2^48 - 1.');
  }

  if (timestampMs === lastTimestamp) {
    sequence = (sequence + 1) & 0x0fff;
  } else {
    lastTimestamp = timestampMs;
    sequence = 0;
  }

  const bytes = new Uint8Array(16);
  bytes[0] = Math.floor(timestampMs / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(timestampMs / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(timestampMs / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(timestampMs / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(timestampMs / 2 ** 8) & 0xff;
  bytes[5] = timestampMs & 0xff;
  bytes[6] = ((sequence >> 8) & 0x0f) | 0x70;
  bytes[7] = sequence & 0xff;
  bytes.set(randomBytes(8), 8);
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => hexByte(byte)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
