import { gatePackTopics } from '../index';

const firstReason = { code: 'reason_a', messageKey: 'pack.sample.reason_a' };
const secondReason = { code: 'reason_b', messageKey: 'pack.sample.reason_b', noteRequired: false };
const reasonWithNote = { code: 'reason_c', messageKey: 'pack.sample.reason_c', noteRequired: true };

const parseReasons = (reasons: unknown[]) => gatePackTopics['stop-reasons'].safeParse({ reasons });

describe('gate stop reasons pack topic', () => {
  it('#1994 TC1 accepts three reasons, and needs no note where the file does not say', () => {
    expect(parseReasons([firstReason, secondReason, reasonWithNote]).data?.reasons).toEqual([
      { ...firstReason, noteRequired: false },
      secondReason,
      reasonWithNote,
    ]);
  });

  it('#1994 TC2 refuses a file with no reason', () => {
    expect(parseReasons([]).error?.issues[0]?.message).toContain('at least one reason');
  });

  it('#1994 TC3 refuses a reason listed twice, naming its code and its position', () => {
    expect(parseReasons([firstReason, secondReason, firstReason]).error?.issues).toEqual([
      expect.objectContaining({
        path: ['reasons', 2],
        message: 'Reason "reason_a" is listed more than once.',
      }),
    ]);
  });

  it.each(['Reason_a', 'reason a'])('#1994 TC4 refuses the code "%s"', (code) => {
    expect(parseReasons([{ ...firstReason, code }]).error?.issues[0]?.path).toEqual([
      'reasons',
      0,
      'code',
    ]);
  });

  it('#1994 TC5 declares stop-reasons as its only topic', () => {
    expect(Object.keys(gatePackTopics)).toEqual(['stop-reasons']);
  });
});
