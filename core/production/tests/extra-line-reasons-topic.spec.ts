import { extraLineReasonsPackSchema, productionPackTopics } from '../index';

const reasonA = { code: 'reason_a', messageKey: 'pack.sample.reason_a' };
const reasonB = { code: 'reason_b', messageKey: 'pack.sample.reason_b' };

const problemsOf = (...reasons: object[]) => {
  const parsed = extraLineReasonsPackSchema.safeParse({ reasons });
  return parsed.error?.issues.map(({ path, message }) => ({ path: path.join('.'), message })) ?? [];
};

describe('the pack topic of the reasons for an extra line', () => {
  it('#1508 is listed under its topic file name', () => {
    expect(productionPackTopics['production-extra-reasons']).toBe(extraLineReasonsPackSchema);
  });

  it('#1508 takes reasons with a code and a message key', () => {
    expect(problemsOf(reasonA, reasonB)).toEqual([]);
  });

  it('#1508 TC1 refuses a code listed twice, and names it', () => {
    expect(problemsOf(reasonA, reasonB, { ...reasonB, code: 'reason_a' })).toEqual([
      { path: 'reasons.2', message: 'Reason "reason_a" is listed more than once.' },
    ]);
  });

  it('#1508 TC1 refuses a message key that is not dotted words', () => {
    expect(problemsOf({ ...reasonA, messageKey: 'reason a' })).toMatchObject([
      { path: 'reasons.0.messageKey' },
    ]);
  });

  it('#1508 refuses a code that no request could carry', () => {
    expect(problemsOf({ ...reasonA, code: 'Reason A' })).toMatchObject([
      { path: 'reasons.0.code' },
    ]);
  });

  it('#1508 refuses an empty list', () => {
    expect(problemsOf()).toMatchObject([{ path: 'reasons' }]);
  });
});
