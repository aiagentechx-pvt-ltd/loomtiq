/**
 * Envelope encryption for stored provider API keys.
 *
 * A key-encryption key (KEK) lives in a KMS and never leaves it. Each tenant has a
 * data-encryption key (DEK) that the KEK wraps; the wrapped DEK is stored. API keys are
 * encrypted with the DEK using AES-256-GCM. The tenant id and credential id are bound
 * into the ciphertext as additional authenticated data, so a ciphertext copied to
 * another tenant or credential fails to decrypt.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/** Wire format: IV (12) | TAG (16) | ciphertext. */
function seal(key: Uint8Array, plaintext: Uint8Array, aad: string): Uint8Array {
  if (key.length !== KEY_LENGTH) throw new Error(`Expected a ${KEY_LENGTH}-byte key`);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LENGTH });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

function open(key: Uint8Array, blob: Uint8Array, aad: string): Uint8Array {
  if (key.length !== KEY_LENGTH) throw new Error(`Expected a ${KEY_LENGTH}-byte key`);
  if (blob.length < IV_LENGTH + TAG_LENGTH + 1) throw new Error('Ciphertext is too short');
  const buf = Buffer.from(blob);
  const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, IV_LENGTH), {
    authTagLength: TAG_LENGTH,
  });
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(buf.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
  return Buffer.concat([decipher.update(buf.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]);
}

/** The only contract the gateway needs from a key management service. */
export interface KmsClient {
  /** Create a fresh 256-bit DEK. `wrappedDek` is persisted; `plaintextDek` is used and discarded. */
  generateDek(): Promise<{ plaintextDek: Uint8Array; wrappedDek: Uint8Array }>;
  unwrapDek(wrappedDek: Uint8Array): Promise<Uint8Array>;
}

/**
 * A KMS stand-in that holds the KEK in process memory. Suitable for development and
 * tests; production should implement `KmsClient` over a real KMS.
 */
export class LocalKms implements KmsClient {
  private readonly kek: Uint8Array;

  constructor(kekBase64: string) {
    this.kek = Buffer.from(kekBase64, 'base64');
    if (this.kek.length !== KEY_LENGTH) throw new Error('The key-encryption key must decode to 32 bytes');
  }

  async generateDek(): Promise<{ plaintextDek: Uint8Array; wrappedDek: Uint8Array }> {
    const plaintextDek = randomBytes(KEY_LENGTH);
    return { plaintextDek, wrappedDek: seal(this.kek, plaintextDek, 'dek') };
  }

  async unwrapDek(wrappedDek: Uint8Array): Promise<Uint8Array> {
    return open(this.kek, wrappedDek, 'dek');
  }
}

/** Create the wrapped DEK for a new tenant. Store the result in the `TenantKeyStore`. */
export async function createTenantKey(kms: KmsClient): Promise<Uint8Array> {
  return (await kms.generateDek()).wrappedDek;
}

function aadFor(tenantId: string, credentialId: string): string {
  return `${tenantId}\u0000${credentialId}`;
}

/** Encrypt a provider API key for storage. */
export async function sealApiKey(
  kms: KmsClient,
  wrappedDek: Uint8Array,
  tenantId: string,
  credentialId: string,
  apiKey: string,
): Promise<Uint8Array> {
  const dek = await kms.unwrapDek(wrappedDek);
  try {
    return seal(dek, Buffer.from(apiKey, 'utf8'), aadFor(tenantId, credentialId));
  } finally {
    dek.fill(0);
  }
}

/** Decrypt a stored API key. Throws if the ciphertext was altered or belongs to another tenant or credential. */
export async function openApiKey(
  kms: KmsClient,
  wrappedDek: Uint8Array,
  tenantId: string,
  credentialId: string,
  ciphertext: Uint8Array,
): Promise<string> {
  const dek = await kms.unwrapDek(wrappedDek);
  try {
    return Buffer.from(open(dek, ciphertext, aadFor(tenantId, credentialId))).toString('utf8');
  } finally {
    dek.fill(0);
  }
}
