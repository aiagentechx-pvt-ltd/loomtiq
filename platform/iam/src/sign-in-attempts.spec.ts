import { attemptKey, backoffMs } from './sign-in-attempts.js';

const secret = 'a-server-secret-of-at-least-32-characters';

describe('attemptKey', () => {
  it('is the same for the same code in the same customer', () => {
    expect(attemptKey(secret, 'org-1', 'emp001')).toBe(attemptKey(secret, 'org-1', 'emp001'));
  });

  it('differs between customers, so one code is two accounts', () => {
    expect(attemptKey(secret, 'org-1', 'emp001')).not.toBe(attemptKey(secret, 'org-2', 'emp001'));
  });

  it('is a keyed digest: another secret gives another value, so a stored value cannot be tested against guessed codes', () => {
    expect(attemptKey(secret, 'org-1', 'emp001')).not.toBe(
      attemptKey('another-secret-of-at-least-32-characters', 'org-1', 'emp001'),
    );
  });

  it('is a digest, so a password typed as a code is not kept', () => {
    expect(attemptKey(secret, 'org-1', 'my-secret-password')).not.toContain('secret');
  });
});

describe('backoffMs', () => {
  it('starts at ten seconds and doubles', () => {
    expect(backoffMs(0, 15)).toBe(10_000);
    expect(backoffMs(1, 15)).toBe(20_000);
    expect(backoffMs(3, 15)).toBe(80_000);
  });

  it('never waits longer than the window', () => {
    expect(backoffMs(30, 15)).toBe(15 * 60_000);
    expect(backoffMs(200, 1)).toBe(60_000);
  });
});
