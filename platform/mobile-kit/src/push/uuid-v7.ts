const TIMESTAMP_BYTES = 6;
const RANDOM_BYTES = 10;
const VERSION_7 = 0x70;
const VARIANT_RFC_9562 = 0x80;

/** The ten random bytes fill the version, the variant and the rest of the id; the caller clock is the timestamp. */
export function uuidV7(randomBytes: Uint8Array, nowMs: number): string {
  if (randomBytes.length !== RANDOM_BYTES) {
    throw new Error(`A UUIDv7 needs ${RANDOM_BYTES} random bytes, got ${randomBytes.length}.`);
  }
  const bytes = new Uint8Array(TIMESTAMP_BYTES + RANDOM_BYTES);
  for (let index = 0; index < TIMESTAMP_BYTES; index += 1) {
    bytes[index] = Math.floor(nowMs / 2 ** (8 * (TIMESTAMP_BYTES - 1 - index))) % 256;
  }
  bytes.set(randomBytes, TIMESTAMP_BYTES);
  bytes[6] = VERSION_7 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = VARIANT_RFC_9562 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
