import { readBadge } from './badge-code';

const TOKEN = 'lq1.V2hhdCBhIHNlY3JldCB0b2tlbiE';

it('#646 TC1 an issued badge names its holder by the whole code, whatever the policy says of typed codes', () => {
  const reading = { kind: 'person', person: { badgeToken: TOKEN } };
  expect(readBadge(TOKEN, { codePinAllowed: true })).toEqual(reading);
  expect(readBadge(TOKEN, { codePinAllowed: false })).toEqual(reading);
});

it('#646 TC1 an employee code names the person where the policy takes employee codes', () => {
  expect(readBadge('EMP-0042', { codePinAllowed: true })).toEqual({
    kind: 'person',
    person: { employeeCode: 'EMP-0042' },
  });
  expect(readBadge('EMP-0042', { codePinAllowed: false })).toEqual({ kind: 'notAllowed' });
});

it.each([
  ['a web address', 'https://example.com/menu'],
  ['a text with spaces', 'Fabric store door'],
  ['a text longer than an employee code', 'A'.repeat(65)],
  ['an issued badge with a broken secret', 'lq1.not a token'],
  ['an issued badge with no secret', 'lq1.'],
  ['an issued badge behind typed text', `EMP-00${TOKEN}`],
  ['an issued badge read with Caps Lock on', TOKEN.toUpperCase()],
])('#646 TC2 %s is not a badge', (_name, code) => {
  expect(readBadge(code, { codePinAllowed: true })).toEqual({ kind: 'notABadge' });
});
