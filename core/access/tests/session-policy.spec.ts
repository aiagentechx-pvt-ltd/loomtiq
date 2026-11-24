import { uuidv7 } from '@loomtiq/db';
import type { IdentityDirectory, PolicyLevelData } from '../application/identity';
import {
  POLICY_CACHE_MS,
  POLICY_STALE_LIMIT_MS,
  SessionPolicyReader,
} from '../application/session-lifecycle';

function level(values: Record<string, number | boolean>): PolicyLevelData {
  return {
    id: uuidv7(),
    version: 1,
    updatedAt: new Date(),
    updatedBy: 'test',
    overrides: {},
    values: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, { value, source: 'customer' as const }]),
    ),
  };
}

describe('the session policy read, with a fake clock', () => {
  const start = Date.parse('2026-11-23T08:00:00.000Z');
  let now = start;
  let down = false;
  let reads = 0;
  let idle = 5;
  const identity = {
    readPolicy: () => {
      reads += 1;
      return down
        ? Promise.reject(new Error('IAM is down'))
        : Promise.resolve(level({ idleMinutes: idle }));
    },
  } as unknown as IdentityDirectory;
  const tenant = uuidv7();

  beforeEach(() => {
    now = start;
    down = false;
    reads = 0;
    idle = 5;
  });

  it('reuses a read for a short while, then reads again', async () => {
    const reader = new SessionPolicyReader(identity, () => new Date(now));
    expect((await reader.read(tenant)).idleMinutes).toBe(5);
    idle = 9;
    now += POLICY_CACHE_MS - 1;
    expect((await reader.read(tenant)).idleMinutes).toBe(5);
    now += 1;
    expect((await reader.read(tenant)).idleMinutes).toBe(9);
    expect(reads).toBe(2);
  });

  it('uses the last value while IAM is down, for 15 minutes at most, then fails closed', async () => {
    const reader = new SessionPolicyReader(identity, () => new Date(now));
    await reader.read(tenant);
    down = true;
    now += POLICY_STALE_LIMIT_MS - 1;
    expect((await reader.read(tenant)).idleMinutes).toBe(5);
    now += 1;
    await expect(reader.read(tenant)).rejects.toThrow('IAM is down');
  });

  it('fails closed at once when IAM is down and nothing was read', async () => {
    down = true;
    const reader = new SessionPolicyReader(identity, () => new Date(now));
    await expect(reader.read(tenant)).rejects.toThrow('IAM is down');
  });

  it('keeps the policies of two customers apart', async () => {
    const reader = new SessionPolicyReader(identity, () => new Date(now));
    await reader.read(tenant);
    idle = 7;
    expect((await reader.read(uuidv7())).idleMinutes).toBe(7);
    expect((await reader.read(tenant)).idleMinutes).toBe(5);
  });
});
