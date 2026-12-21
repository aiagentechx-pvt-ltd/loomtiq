import { observeHashChecks, hashPassword } from './password-hash.js';
import { pinIsAccepted } from './floor-check.js';

// Each check runs scrypt at the production cost, twice: the real one and a timing dummy.
const SCRYPT_TEST_TIMEOUT_MS = 30_000;
const ONE_HOUR_MS = 60 * 60 * 1000;

describe('floor PIN check', () => {
  it(
    'IAM-F01 TC7 hashes nothing for a throttled attempt, even with the right PIN',
    async () => {
      const hash = await hashPassword('1234');
      let checks = 0;
      observeHashChecks(() => {
        checks += 1;
      });
      try {
        expect(
          await pinIsAccepted({
            stored: { hash, expiresAt: null },
            typed: '1234',
            throttled: true,
          }),
        ).toBe('wrong');
      } finally {
        observeHashChecks(null);
      }
      expect(checks).toBe(0);
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );

  it(
    'IAM-F01 accepts the right PIN until its expiry, then says it expired',
    async () => {
      const hash = await hashPassword('1234');
      const now = new Date('2026-12-18T10:00:00Z');
      const accepted = (expiresAt: Date | null, typed = '1234') =>
        pinIsAccepted({ stored: { hash, expiresAt }, typed, throttled: false, now });
      expect(await accepted(null)).toBe('accepted');
      expect(await accepted(new Date(now.getTime() + ONE_HOUR_MS))).toBe('accepted');
      expect(await accepted(new Date(now.getTime() - ONE_HOUR_MS))).toBe('expired');
      expect(await accepted(new Date(now.getTime() - ONE_HOUR_MS), '1235')).toBe('wrong');
    },
    SCRYPT_TEST_TIMEOUT_MS,
  );
});
