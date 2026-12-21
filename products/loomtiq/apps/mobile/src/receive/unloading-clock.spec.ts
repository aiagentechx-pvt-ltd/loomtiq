import { clockText, workedSecondsAt } from './unloading-clock';

const SINCE = '2026-12-21T08:00:00.000Z';
const sinceMs = Date.parse(SINCE);

it('APP-FA09 TC1 a running unloading adds the stretch since it began to the seconds worked', () => {
  const running = { state: 'running', workedSeconds: 2280, runningSince: SINCE } as const;
  expect(workedSecondsAt(running, sinceMs)).toBe(2280);
  expect(workedSecondsAt(running, sinceMs + 90_900)).toBe(2370);
});

it('APP-FA09 TC1 a paused or finished unloading shows the seconds worked and does not move', () => {
  expect(
    workedSecondsAt({ state: 'paused', workedSeconds: 2280, runningSince: null }, sinceMs + 60_000),
  ).toBe(2280);
  expect(
    workedSecondsAt({ state: 'completed', workedSeconds: 7, runningSince: null }, sinceMs),
  ).toBe(7);
});

it('APP-FA09 TC1 a device clock behind the server never takes seconds away', () => {
  const running = { state: 'running', workedSeconds: 2280, runningSince: SINCE } as const;
  expect(workedSecondsAt(running, sinceMs - 600_000)).toBe(2280);
});

it('APP-FA09 TC1 the clock is written as hours, minutes and seconds', () => {
  expect(clockText(2280)).toBe('00:38:00');
  expect(clockText(0)).toBe('00:00:00');
  expect(clockText(3661)).toBe('01:01:01');
  expect(clockText(100 * 3600)).toBe('100:00:00');
});
