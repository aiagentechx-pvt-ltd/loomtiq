import { sessionViewSchema, unlockSessionSchema } from '../src';

describe('session contracts', () => {
  it('reads a session view with every key the contract names', () => {
    const view = {
      state: 'locked',
      idleLimitSeconds: 300,
      warnAtSeconds: 240,
      absoluteExpiresAt: '2026-11-23T12:00:00.000Z',
      keepSignedIn: true,
    };
    expect(sessionViewSchema.parse(view)).toEqual(view);
  });

  it('refuses a state that is not active, locked or expired', () => {
    const view = {
      state: 'ended',
      idleLimitSeconds: 300,
      warnAtSeconds: 240,
      absoluteExpiresAt: '2026-11-23T12:00:00.000Z',
      keepSignedIn: false,
    };
    expect(sessionViewSchema.safeParse(view).success).toBe(false);
  });

  it('needs a password to unlock, and bounds its length', () => {
    expect(unlockSessionSchema.safeParse({ password: '' }).success).toBe(false);
    expect(unlockSessionSchema.safeParse({}).success).toBe(false);
    expect(unlockSessionSchema.safeParse({ password: 'x'.repeat(1025) }).success).toBe(false);
    expect(unlockSessionSchema.parse({ password: 'secret' })).toEqual({ password: 'secret' });
  });
});
