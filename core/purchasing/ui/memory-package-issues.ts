import {
  flagPackageIssueSchema,
  packageIssueErrors,
  packageWeightErrors,
  purchasingCommandErrors,
  purchasingMessages,
  type FlagPackageIssueInput,
  type GoodsReceiptDetail,
  type PackageIssueReasons,
  type PackageIssueResult,
} from '@loomtiq/contracts';
import { MemoryPackageWeights } from './memory-package-weights';
import { fail, nextId, type Person } from './memory-receiving-helpers';
import type { PackageIssueWriteResult } from './purchasing-read-api';
import type { PurchasingReceivingSample } from './purchasing-receiving-sample';

const ISSUE_ID_PREFIX = 14;

interface BoundIssues {
  sample: Pick<PurchasingReceivingSample, 'packageIssueReasons' | 'receivedPackages'>;
  goodsReceipts: Map<string, GoodsReceiptDetail>;
  by: Person;
}

/** The package issue reasons of the memory purchasing API, and flagging issues on its packages. */
export class MemoryPackageIssues extends MemoryPackageWeights {
  private readonly flagged = new Map<string, { payloadKey: string; result: PackageIssueResult }>();
  private bound: BoundIssues | null = null;

  protected bindPackageIssues(bound: BoundIssues): void {
    this.bound = bound;
  }

  packageIssueReasons(): Promise<PackageIssueReasons> {
    return Promise.resolve({ rows: structuredClone(this.bound?.sample.packageIssueReasons ?? []) });
  }

  flagPackageIssue(command: FlagPackageIssueInput): Promise<PackageIssueWriteResult> {
    return Promise.resolve(this.flag(command));
  }

  private flag(command: FlagPackageIssueInput): PackageIssueWriteResult {
    const parsed = flagPackageIssueSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue?.message ?? purchasingMessages.reasonRequired;
      return fail({ code: 'WRITE-001', message }, issue?.path.join('.'));
    }
    const payloadKey = JSON.stringify(parsed.data);
    const replay = this.flagged.get(parsed.data.commandId);
    if (replay) {
      return replay.payloadKey === payloadKey
        ? { ok: true, issue: replay.result }
        : fail(purchasingCommandErrors.idempotencyConflict);
    }
    const answer = this.store(parsed.data);
    if (answer.ok) {
      this.flagged.set(parsed.data.commandId, { payloadKey, result: answer.issue });
    }
    return answer;
  }

  private store(input: FlagPackageIssueInput): PackageIssueWriteResult {
    const { commandId, goodsReceiptId, packageId, photoFileIds } = input;
    if (this.bound === null) return fail(packageIssueErrors.notAvailable);
    const { sample, goodsReceipts, by } = this.bound;
    const { packageIssueReasons, receivedPackages } = sample;
    if (packageIssueReasons.length === 0) return fail(packageIssueErrors.notAvailable);
    const reason = packageIssueReasons.find(({ code }) => code === input.reasonCode);
    if (!reason) return fail(packageIssueErrors.reasonUnknown, 'reasonCode');
    const receipt = goodsReceipts.get(goodsReceiptId);
    const row = receivedPackages.find((candidate) => candidate.packageId === packageId);
    if (receipt?.status !== 'draft' || !row) {
      return fail(packageWeightErrors.packageNotOnReceipt, 'packageId');
    }
    const issueId = nextId(ISSUE_ID_PREFIX, receipt.packageIssues.length + 1);
    receipt.packageIssues.push({
      issueId,
      packageId,
      packageCode: row.packageCode,
      packageLabel: row.label,
      reason,
      photoFileIds,
      flaggedAt: new Date().toISOString(),
      flaggedBy: by,
    });
    return { ok: true, issue: { commandId, goodsReceiptId, packageId, issueId } };
  }
}
