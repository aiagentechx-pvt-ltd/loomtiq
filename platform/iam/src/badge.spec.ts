import {
  BADGE_PAYLOAD_PREFIX,
  BADGE_TOKEN_BYTES,
  hashBadgePayload,
  newBadgePayload,
} from './badge.js';

describe('badge payload', () => {
  it('IAM-D03 TC6 holds at least 128 bits, starts with lq1. and is never the same twice', () => {
    const payloads = Array.from({ length: 200 }, () => newBadgePayload());
    expect(new Set(payloads).size).toBe(payloads.length);
    for (const payload of payloads) {
      expect(payload.startsWith(BADGE_PAYLOAD_PREFIX)).toBe(true);
      const token = payload.slice(BADGE_PAYLOAD_PREFIX.length);
      expect(Buffer.from(token, 'base64url').length * 8).toBeGreaterThanOrEqual(128);
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    }
    expect(BADGE_TOKEN_BYTES * 8).toBeGreaterThanOrEqual(128);
  });

  it('IAM-D03 TC6 carries nothing about the person and hashes to a value that does not hold it', () => {
    const payload = newBadgePayload();
    expect(payload).not.toContain('EMP-0001');
    expect(hashBadgePayload(payload)).toBe(hashBadgePayload(payload));
    expect(hashBadgePayload(payload)).not.toContain(payload);
  });
});
