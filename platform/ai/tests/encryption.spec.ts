import { randomBytes } from 'node:crypto';
import { createTenantKey, LocalKms, openApiKey, sealApiKey } from '../src';

const newKms = () => new LocalKms(randomBytes(32).toString('base64'));

describe('envelope encryption of provider keys', () => {
  it('round trips an API key and does not store it in clear', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'sk-ant-very-secret');
    expect(Buffer.from(sealed).includes(Buffer.from('sk-ant-very-secret'))).toBe(false);
    expect(await openApiKey(kms, wrapped, 't1', 'c1', sealed)).toBe('sk-ant-very-secret');
  });

  it('produces a different ciphertext each time', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const a = await sealApiKey(kms, wrapped, 't1', 'c1', 'same');
    const b = await sealApiKey(kms, wrapped, 't1', 'c1', 'same');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('detects tampering with any byte of the ciphertext', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'secret');
    for (const index of [0, 12, 28, sealed.length - 1]) {
      const copy = Uint8Array.from(sealed);
      copy[index] = (copy[index] ?? 0) ^ 0x01;
      await expect(openApiKey(kms, wrapped, 't1', 'c1', copy)).rejects.toThrow();
    }
  });

  it('rejects a truncated ciphertext', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    await expect(openApiKey(kms, wrapped, 't1', 'c1', new Uint8Array(10))).rejects.toThrow();
  });

  it('refuses a ciphertext moved to another tenant or credential', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'secret');
    await expect(openApiKey(kms, wrapped, 't2', 'c1', sealed)).rejects.toThrow();
    await expect(openApiKey(kms, wrapped, 't1', 'c2', sealed)).rejects.toThrow();
  });

  it('refuses a data key from another tenant and a different key-encryption key', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const otherWrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'secret');
    await expect(openApiKey(kms, otherWrapped, 't1', 'c1', sealed)).rejects.toThrow();
    await expect(openApiKey(newKms(), wrapped, 't1', 'c1', sealed)).rejects.toThrow();
  });

  it('#145 TC3 refuses a ciphertext whose tag is cut to 8 bytes', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'secret');
    const cutTag = Buffer.concat([sealed.subarray(0, 20), sealed.subarray(28)]);
    await expect(openApiKey(kms, wrapped, 't1', 'c1', cutTag)).rejects.toThrow();
  });

  it('#145 TC4 still opens a normal ciphertext', async () => {
    const kms = newKms();
    const wrapped = await createTenantKey(kms);
    const sealed = await sealApiKey(kms, wrapped, 't1', 'c1', 'secret');
    expect(await openApiKey(kms, wrapped, 't1', 'c1', sealed)).toBe('secret');
  });

  it('rejects a key-encryption key of the wrong length', () => {
    expect(() => new LocalKms(Buffer.alloc(16).toString('base64'))).toThrow();
  });
});
