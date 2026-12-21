import { FLOOR_CREDENTIAL_BYTES, hashFloorCredential, newFloorCredential } from './floor-device.js';

describe('floor device credential', () => {
  it('IAM-D02 TC7 holds at least 128 bits and is never the same twice', () => {
    const credentials = Array.from({ length: 200 }, () => newFloorCredential());
    expect(new Set(credentials).size).toBe(credentials.length);
    for (const credential of credentials) {
      expect(Buffer.from(credential, 'base64url').length * 8).toBeGreaterThanOrEqual(128);
      expect(credential).toMatch(/^[A-Za-z0-9_-]+$/);
    }
    expect(FLOOR_CREDENTIAL_BYTES * 8).toBeGreaterThanOrEqual(128);
  });

  it('IAM-D02 TC7 hashes the same credential to the same value and never returns it', () => {
    const credential = newFloorCredential();
    expect(hashFloorCredential(credential)).toBe(hashFloorCredential(credential));
    expect(hashFloorCredential(credential)).not.toContain(credential);
  });
});
