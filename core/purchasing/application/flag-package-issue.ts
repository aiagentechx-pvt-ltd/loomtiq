import { permissionKey } from '@loomtiq/auth';
import {
  flagPackageIssueSchema,
  packageIssueErrors,
  packageIssueResultSchema,
  type FlagPackageIssueInput,
  type PackageIssueResult,
} from '@loomtiq/contracts';
import type { CommandDefinition } from '@loomtiq/write';
import { goodsReceiptSave } from '../domain/permissions';
import { insertPackageIssue } from '../infra/package-issue-repository';
import { lockGoodsReceipt } from '../infra/unloading-repository';
import { assertBranchInScope, refuseWith } from './errors';
import { loadOpenDraft } from './goods-receipt-load';
import { attachPackageIssuePhotos } from './goods-receipt-photos';
import type { PurchasingCommandOptions } from './options';
import { loadDeclaredPackage } from './package-on-receipt';
import type { PurchasingPorts } from './ports';

/** The reason must be one of the edition's. An edition without reasons flags no package at all. */
function assertIssueReason(
  ports: Pick<PurchasingPorts, 'packageIssueReasons'>,
  reasonCode: string,
): void {
  const reasons = ports.packageIssueReasons?.() ?? [];
  if (reasons.length === 0) {
    refuseWith(packageIssueErrors.notAvailable, 'reasonCode', reasonCode);
  }
  if (!reasons.some((reason) => reason.code === reasonCode)) {
    refuseWith(packageIssueErrors.reasonUnknown, 'reasonCode', reasonCode);
  }
}

/** The one audited insert of a flag. */
function flaggedRow(input: FlagPackageIssueInput, flag: { issueId: string; branchId: string }) {
  return {
    entity: 'goods_receipt_package_issue',
    entityId: flag.issueId,
    action: 'insert' as const,
    branchId: flag.branchId,
    fields: [
      { field: 'expected_receipt_unit_id', after: input.packageId },
      { field: 'reason_code', after: input.reasonCode },
      { field: 'photos', after: input.photoFileIds.length },
    ],
  };
}

/**
 * Records an issue a receiver saw on one declared package of a draft goods receipt, with its photos.
 * It changes no quantity, no line and no version of the receipt, so a draft someone else has open
 * can still be saved. Flagging the package again adds another issue.
 */
export function flagPackageIssueCommand(
  options: PurchasingCommandOptions,
): CommandDefinition<FlagPackageIssueInput, PackageIssueResult> {
  return {
    module: 'purchasing',
    name: 'flag_package_issue',
    permission: { kind: 'catalogue', key: permissionKey(goodsReceiptSave) },
    schema: flagPackageIssueSchema,
    commandId: (input) => input.commandId,
    resultSchema: packageIssueResultSchema,
    handle: async ({ tx, input, scope, stamp, actor, auth }) => {
      assertBranchInScope(scope, options.branchId);
      await lockGoodsReceipt(tx, input.goodsReceiptId);
      const receipt = await loadOpenDraft(tx, input.goodsReceiptId, options.branchId);
      const declaredPackage = await loadDeclaredPackage(tx, receipt, input.packageId);
      assertIssueReason(options.ports, input.reasonCode);
      await attachPackageIssuePhotos(tx, {
        auth,
        goodsReceiptId: receipt.id,
        photoFileIds: input.photoFileIds,
      });
      const issueId = await insertPackageIssue(tx, {
        goodsReceipt: receipt,
        expectedReceiptUnitId: declaredPackage.id,
        reasonCode: input.reasonCode,
        photoAttachmentIds: input.photoFileIds,
        by: { id: actor.id, name: actor.label },
        stamp,
      });
      return {
        result: {
          commandId: input.commandId,
          goodsReceiptId: receipt.id,
          packageId: declaredPackage.id,
          issueId,
        },
        auditedRows: [flaggedRow(input, { issueId, branchId: receipt.branchId })],
      };
    },
  };
}
