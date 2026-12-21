import { endsItsTokens } from './session-end.js';

const now = new Date('2026-12-21T10:00:00Z');
const live = { expiresAt: new Date('2026-12-21T10:00:01Z'), deviceId: null };
const expired = { expiresAt: new Date('2026-12-21T09:59:59Z'), deviceId: null };

describe('which deleted sessions take their refresh tokens with them', () => {
  it.each([
    ['/oauth2/end-session'],
    ['/oauth2/end-session/confirm'],
    ['/sign-out'],
    ['/revoke-session'],
    ['/revoke-sessions'],
    ['/revoke-other-sessions'],
    [undefined],
  ])('#969 TC1 a live session ended at %s does', (path) => {
    expect(endsItsTokens(live, path, now)).toBe(true);
  });

  it.each([
    ['/oauth2/end-session'],
    ['/oauth2/end-session/confirm'],
    ['/sign-out'],
    ['/revoke-session'],
    ['/revoke-sessions'],
  ])('#969 TC3 an expired session that the person ends at %s does', (path) => {
    expect(endsItsTokens(expired, path, now)).toBe(true);
  });

  it.each([['/get-session'], ['/oauth2/authorize'], [undefined]])(
    '#969 an expired session cleared away at %s keeps them',
    (path) => {
      expect(endsItsTokens(expired, path, now)).toBe(false);
    },
  );

  it('#969 an expired session on a floor device does', () => {
    expect(endsItsTokens({ ...expired, deviceId: 'device-1' }, '/get-session', now)).toBe(true);
  });
});
