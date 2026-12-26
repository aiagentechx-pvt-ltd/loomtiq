import { packageIssueReasonsPackSchema, purchasingPackTopics } from '../domain';

const reason = { code: 'reason_a', messageKey: 'pack.issue.reason_a' };

function problemsOf(pack: unknown): string[] {
  const parsed = packageIssueReasonsPackSchema.safeParse(pack);
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('package issue reasons pack topic', () => {
  it('#1746 TC1 accepts reasons and lists the topic by its file name', () => {
    expect(problemsOf({ reasons: [reason] })).toEqual([]);
    expect(purchasingPackTopics['package-issue-reasons']).toBe(packageIssueReasonsPackSchema);
  });

  it('#1746 TC3 refuses a repeated reason, naming its code', () => {
    expect(problemsOf({ reasons: [reason, reason] })).toEqual([
      'reasons.1.code: Reason "reason_a" is listed more than once.',
    ]);
  });

  it('refuses a code with capitals or spaces', () => {
    expect(problemsOf({ reasons: [{ ...reason, code: 'Reason A' }] })).toEqual([
      expect.stringMatching(/^reasons\.0\.code: /),
    ]);
  });

  it('refuses a message key without a dot', () => {
    expect(problemsOf({ reasons: [{ ...reason, messageKey: 'plain' }] })).toEqual([
      'reasons.0.messageKey: Message key is dotted words.',
    ]);
  });

  it('refuses a pack with no reasons', () => {
    expect(problemsOf({ reasons: [] })).toEqual([
      'reasons: Reasons must list at least one reason.',
    ]);
  });
});
