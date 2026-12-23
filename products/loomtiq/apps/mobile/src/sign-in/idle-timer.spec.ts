import { checkSession, type SessionLimits } from './idle-timer';

const SIGNED_IN_AT = 1_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const limits = { idleMinutes: 5, absoluteHours: 12, warnSeconds: 60 };

const checkAfter = (elapsed: number, touchedAfter = 0, changes: Partial<SessionLimits> = {}) =>
  checkSession(
    { ...limits, ...changes },
    { signedInAt: SIGNED_IN_AT, touchedAt: SIGNED_IN_AT + touchedAfter },
    SIGNED_IN_AT + elapsed,
  );

it('#651 TC1 the session is over when nothing touched the device for the idle minutes', () => {
  expect(checkAfter(5 * MINUTE - 1).kind).toBe('warning');
  expect(checkAfter(5 * MINUTE)).toEqual({ kind: 'over', reason: 'idle' });
});

it('#651 TC2 a touch gives the full idle time again', () => {
  expect(checkAfter(5 * MINUTE, 4 * MINUTE)).toEqual({
    kind: 'running',
    nextCheckAt: SIGNED_IN_AT + 8 * MINUTE,
  });
});

it('#651 TC3 the longest time for one sign-in ends the session whatever the activity', () => {
  expect(checkAfter(12 * HOUR, 12 * HOUR - SECOND)).toEqual({ kind: 'over', reason: 'absolute' });
});

it('#651 TC3 with no longest time only the idle time counts', () => {
  const justTouched = checkAfter(20 * HOUR, 20 * HOUR, { absoluteHours: undefined });
  expect(justTouched.kind).toBe('running');
});

it('#651 TC6 the warning comes the policy seconds before each end', () => {
  expect(checkAfter(4 * MINUTE - 1).kind).toBe('running');
  expect(checkAfter(4 * MINUTE)).toEqual({
    kind: 'warning',
    reason: 'idle',
    nextCheckAt: SIGNED_IN_AT + 5 * MINUTE,
  });
  expect(checkAfter(12 * HOUR - MINUTE, 12 * HOUR - MINUTE)).toMatchObject({
    kind: 'warning',
    reason: 'absolute',
  });
});

it('#651 TC6 the warning for the longest time comes on time also when it is longer than the idle time', () => {
  const longWarning = { idleMinutes: 1, warnSeconds: 300 };
  const fiveMinutesBefore = 12 * HOUR - 5 * MINUTE;
  expect(checkAfter(fiveMinutesBefore - 1, fiveMinutesBefore - 1, longWarning).kind).toBe(
    'running',
  );
  expect(checkAfter(fiveMinutesBefore, fiveMinutesBefore, longWarning)).toMatchObject({
    kind: 'warning',
    reason: 'absolute',
  });
});

it('#651 TC6 a warning time longer than the idle time does not warn a person who has just touched the screen', () => {
  const longWarning = { idleMinutes: 1, warnSeconds: 300 };
  expect(checkAfter(30 * SECOND - 1, 0, longWarning).kind).toBe('running');
  expect(checkAfter(30 * SECOND, 0, longWarning).kind).toBe('warning');
});
