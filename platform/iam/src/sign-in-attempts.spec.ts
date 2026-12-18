import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { iamTables } from './schema.js';
import { attemptKey, backoffMs, beginAttempt } from './sign-in-attempts.js';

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

describe('IAM-D07 the device id and the throttle', () => {
  const NOW = new Date('2026-12-18T10:00:00Z');
  const limits = { attempts: 5, windowMinutes: 15 };
  const source = {
    organizationId: 'org-1',
    accountKey: 'key-1',
    ip: '203.0.113.7',
    userAgent: null,
  };

  /** Runs `beginAttempt` against a database that records each statement with its parameters and answers every count as past the limit. */
  async function statementsOf(deviceId: string | undefined) {
    const pool = new Pool();
    const sent: { text: string; params: unknown }[] = [];
    vi.spyOn(pool, 'query').mockImplementation((...args: unknown[]) => {
      const config: unknown = args[0];
      const text =
        typeof config === 'object' && config !== null && 'text' in config
          ? String(config.text)
          : '';
      sent.push({ text, params: args[1] });
      const answer = text.startsWith('insert')
        ? ['attempt-1']
        : [text.includes('count(') ? 100 : null, NOW.toISOString()];
      const rows = text.startsWith('select') && !text.includes('count(') ? [[null]] : [answer];
      return Promise.resolve({ rows, rowCount: rows.length, fields: [] });
    });
    const db = drizzle(pool, { schema: iamTables });
    const attempt = await beginAttempt(db, { ...source, deviceId }, limits, NOW);
    return { sent, attempt };
  }

  const countsOf = (sent: { text: string }[]) =>
    sent.filter(({ text }) => text.startsWith('select'));

  it('IAM-D07 TC3 leaves every throttle count as it was: no count reads the device id', async () => {
    const { sent } = await statementsOf('device-1');
    const counts = countsOf(sent);
    expect(counts).toHaveLength(4);
    expect(counts.filter(({ text }) => text.includes('device_id'))).toEqual([]);
  });

  it('IAM-D07 TC3 asks the same count questions with a device id as without one', async () => {
    const withDevice = await statementsOf('device-1');
    const without = await statementsOf(undefined);
    expect(countsOf(withDevice.sent)).toEqual(countsOf(without.sent));
    expect(withDevice.attempt.throttled).toBe(true);
    expect(without.attempt.throttled).toBe(true);
  });
});
