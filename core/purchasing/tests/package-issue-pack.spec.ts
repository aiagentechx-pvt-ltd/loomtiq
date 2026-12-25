import { packageIssueReasonsPackSchema, purchasingPackTopics } from '../domain';

const reason = { code: 'reason_a', messageKey: 'pack.issue.reason_a' };

function issuePathsOf(pack: unknown): string[][] {
  const parsed = packageIssueReasonsPackSchema.safeParse(pack);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.map(String));
}

describe('package issue reasons pack topic', () => {
  it('#1746 TC1 accepts reasons and lists the topic by its file name', () => {
    expect(issuePathsOf({ reasons: [reason] })).toEqual([]);
    expect(purchasingPackTopics['package-issue-reasons']).toBe(packageIssueReasonsPackSchema);
  });

  it('#1746 TC2 refuses a bad reason at its field', () => {
    expect(issuePathsOf({ reasons: [{ ...reason, code: 'Reason A' }] })).toEqual([
      ['reasons', '0', 'code'],
    ]);
    expect(issuePathsOf({ reasons: [{ ...reason, messageKey: 'plain' }] })).toEqual([
      ['reasons', '0', 'messageKey'],
    ]);
  });

  it('#1746 TC2 refuses a repeated code at the repeat', () => {
    expect(issuePathsOf({ reasons: [reason, reason] })).toEqual([['reasons', '1', 'code']]);
  });

  it('#1746 TC2 refuses a pack with no reasons', () => {
    expect(issuePathsOf({ reasons: [] })).toEqual([['reasons']]);
  });
});
