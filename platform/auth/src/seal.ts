import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

const AUTH_TAG_LENGTH = 16;

/** AES-256-GCM. The key is 32 bytes. Output is base64url and cookie-safe. */
export function seal(payload: unknown, key: Buffer): string {
  assertKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString('base64url');
}

export function openSeal(sealed: string, key: Buffer): unknown {
  assertKey(key);
  const bytes = Buffer.from(sealed, 'base64url');
  if (bytes.length < 28) {
    throw new Error('Sealed payload is too short.');
  }
  const iv = bytes.subarray(0, 12);
  const tag = bytes.subarray(12, 28);
  const ciphertext = bytes.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(tag);
  const json = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(json) as unknown;
}

export function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  if (leftBytes.length !== rightBytes.length) {
    return false;
  }
  return timingSafeEqual(leftBytes, rightBytes);
}

function assertKey(key: Buffer): void {
  if (key.length !== 32) {
    throw new Error('Session key must be 32 bytes.');
  }
}
