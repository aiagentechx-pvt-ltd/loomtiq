import type { NewPackageIssue } from '../../infra/package-issue-repository';
import type { Writer } from './purchasing-fixtures';

/** An issue on one declared package, flagged now by the tenant's corporate user, without photos. */
export function packageIssueBy(
  writer: Writer,
  parents: { goodsReceiptId: string; expectedReceiptUnitId: string },
): NewPackageIssue {
  const actorId = writer.tenant.users.corporate.id;
  return {
    goodsReceipt: { id: parents.goodsReceiptId, branchId: writer.branchId },
    expectedReceiptUnitId: parents.expectedReceiptUnitId,
    reasonCode: 'reason_a',
    photoAttachmentIds: [],
    by: { id: actorId, name: 'Sample Clerk' },
    stamp: { tenantId: writer.tenant.id, actorId, at: new Date(), version: 1 },
  };
}
