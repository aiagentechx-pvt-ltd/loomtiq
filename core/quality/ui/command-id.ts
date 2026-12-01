const TIMESTAMP_HEX_DIGITS = 12;
const RANDOM_BYTES = 10;
const VARIANT_NIBBLES = '89ab';

/** A browser-safe UUIDv7 made once per user intent and reused on every retry (ADR-0008). */
export function newCommandId(now: number = Date.now()): string {
  const time = now.toString(16).padStart(TIMESTAMP_HEX_DIGITS, '0');
  const random = Array.from(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const variant = VARIANT_NIBBLES[parseInt(random[3] ?? '0', 16) % VARIANT_NIBBLES.length];
  return [
    time.slice(0, 8),
    time.slice(8),
    `7${random.slice(0, 3)}`,
    `${variant}${random.slice(4, 7)}`,
    random.slice(7, 19).padEnd(12, '0'),
  ].join('-');
}
