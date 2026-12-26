import type { findPackageIssues } from '../infra/package-issue-repository';

type StoredPackageIssue = Awaited<ReturnType<typeof findPackageIssues>>[number];

/** A stored issue as the receipt shows it. A reason the edition no longer has shows its code. */
export function packageIssueView(
  issue: StoredPackageIssue,
  reasonLabels: ReadonlyMap<string, string>,
) {
  return {
    issueId: issue.id,
    packageId: issue.packageId,
    packageCode: issue.packageCode,
    packageLabel: issue.packageLabel,
    reason: {
      code: issue.reasonCode,
      label: reasonLabels.get(issue.reasonCode) ?? issue.reasonCode,
    },
    photoFileIds: issue.photoAttachmentIds,
    flaggedAt: issue.flaggedAt.toISOString(),
    flaggedBy: { id: issue.flaggedById, name: issue.flaggedByName },
  };
}
