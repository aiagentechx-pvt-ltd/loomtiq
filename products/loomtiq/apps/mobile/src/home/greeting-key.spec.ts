import { translate } from '@loomtiq/i18n';
import { greetingKey } from './greeting-key';

const DHAKA = 'Asia/Dhaka';

it.each([
  ['00:00', 'Good morning, Ravi'],
  ['11:59', 'Good morning, Ravi'],
  ['12:00', 'Good afternoon, Ravi'],
  ['16:59', 'Good afternoon, Ravi'],
  ['17:00', 'Good evening, Ravi'],
  ['23:59', 'Good evening, Ravi'],
])('#1290 TC1 at %s at the branch the greeting is "%s"', (time, greeting) => {
  const now = new Date(`2026-12-24T${time}:00+06:00`);
  expect(translate(greetingKey(now, DHAKA), { name: 'Ravi' })).toBe(greeting);
});

it('#1290 TC2 one moment is morning at one branch and evening at another', () => {
  const now = new Date('2026-12-24T14:00:00Z');
  expect(greetingKey(now, 'America/New_York')).toBe('shell.home.greeting.morning');
  expect(greetingKey(now, DHAKA)).toBe('shell.home.greeting.evening');
});

it.each([
  ['without a time zone', undefined],
  ['with a time zone the device does not know', 'Nowhere/Unknown'],
])("#1290 TC2 %s the greeting follows the device's clock", (_case, timeZone) => {
  expect(greetingKey(new Date(2026, 11, 24, 11, 59), timeZone)).toBe('shell.home.greeting.morning');
  expect(greetingKey(new Date(2026, 11, 24, 17, 0), timeZone)).toBe('shell.home.greeting.evening');
});
