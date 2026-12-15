import { PartyRateLimit } from '../application/party-rate-limit';
import { partyRequestLimits } from '../domain/party-request-limits';

describe('PartyRateLimit', () => {
  it('SUP-A03 TC4 at most 10000 keys are held and the oldest is dropped', () => {
    const now = new Date('2026-12-15T10:00:00.000Z');
    const limiter = new PartyRateLimit(() => now);
    const count = (user: number): number | null =>
      limiter.admit({ userId: `user-${String(user)}`, write: false, address: undefined });
    // Each request uses one key; user 0 is the oldest and has used up its 120.
    for (let n = 0; n < partyRequestLimits.perUser; n += 1) {
      count(0);
    }
    expect(count(0)).not.toBeNull();
    for (let user = 1; user <= partyRequestLimits.maxKeys; user += 1) {
      count(user);
    }
    // 10 001 users have been seen: user 0 was dropped, so its count starts again.
    expect(count(0)).toBeNull();
  });
});
