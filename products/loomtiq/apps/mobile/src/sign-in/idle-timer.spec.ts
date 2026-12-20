import { idleDeadline, isIdleDue, millisecondsUntilDue } from './idle-timer';

const TOUCHED_AT = 1_000_000;
const TEN_MINUTES = 600_000;

it('APP-FA03 TC1 the deadline is the idle minutes after the last touch', () => {
  expect(idleDeadline(TOUCHED_AT, 10)).toBe(TOUCHED_AT + TEN_MINUTES);
});

it('APP-FA03 TC1 a person is not idle until the deadline is reached', () => {
  const deadline = idleDeadline(TOUCHED_AT, 10);
  expect(isIdleDue(deadline, deadline - 1)).toBe(false);
  expect(isIdleDue(deadline, deadline)).toBe(true);
});

it('APP-FA03 TC2 a touch moves the deadline a full idle period ahead', () => {
  const firstDeadline = idleDeadline(TOUCHED_AT, 10);
  const touchedLater = TOUCHED_AT + 9 * 60_000;
  expect(idleDeadline(touchedLater, 10)).toBeGreaterThan(firstDeadline);
  expect(isIdleDue(idleDeadline(touchedLater, 10), firstDeadline)).toBe(false);
});

it('APP-FA03 TC3 coming back from the background past the deadline is due', () => {
  const deadline = idleDeadline(TOUCHED_AT, 10);
  expect(isIdleDue(deadline, deadline + 3_600_000)).toBe(true);
  expect(millisecondsUntilDue(deadline, deadline + 3_600_000)).toBe(0);
});

it('APP-FA03 TC1 the wait before the next check is what is left until the deadline', () => {
  expect(millisecondsUntilDue(idleDeadline(TOUCHED_AT, 10), TOUCHED_AT + 60_000)).toBe(540_000);
});
