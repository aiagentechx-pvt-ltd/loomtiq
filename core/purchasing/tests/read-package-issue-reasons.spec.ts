import { readPackageIssueReasons } from '../application/read-package-issue-reasons';

describe('package issue reasons read', () => {
  it('#1746 TC1 lists the reasons in the pack order', () => {
    const reasons = [
      { code: 'reason_b', label: 'Reason B' },
      { code: 'reason_a', label: 'Reason A' },
    ];

    expect(readPackageIssueReasons({ packageIssueReasons: () => reasons }).rows).toEqual(reasons);
  });

  it('#1746 TC3 lists no reasons when the host wires none', () => {
    expect(readPackageIssueReasons({}).rows).toEqual([]);
  });
});
