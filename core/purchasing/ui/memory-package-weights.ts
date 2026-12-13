import {
  packageWeightErrors,
  purchasingCommandErrors,
  purchasingMessages,
  recordPackageWeightSchema,
  type PackageWeightReasons,
  type PackageWeightResult,
  type ReceivedPackages,
  type RecordPackageWeightInput,
} from '@loomtiq/contracts';
import { MemoryPurchasingImports } from './memory-purchasing-imports';
import { weighPackage } from './memory-weigh';
import { fail, nextId, reasonsMissingOf } from './memory-receiving-helpers';
import type { PackageWeightWriteResult } from './purchasing-read-api';
import {
  receivingSamplePeople,
  type PurchasingReceivingSample,
} from './purchasing-receiving-sample';

const WEIGHING_ID_PREFIX = 13;
/** The sample's own weighings use ids 1 to 5, so new ones start after them. */
const FIRST_NEW_WEIGHING = 100;

type StoredWeighing = { payloadKey: string; result: PackageWeightResult };

/** The sample packages and weight reasons of the memory purchasing API, and weighing them. */
export class MemoryPackageWeights extends MemoryPurchasingImports {
  private rows: ReceivedPackages['rows'] = [];
  private reasons: PackageWeightReasons['rows'] = [];
  private readonly weighings = new Map<string, StoredWeighing>();
  private nextWeighing = FIRST_NEW_WEIGHING;
  private hasGoodsReceipt: (goodsReceiptId: string) => boolean = () => false;

  protected bindPackageWeights(
    sample: PurchasingReceivingSample,
    hasGoodsReceipt: (goodsReceiptId: string) => boolean,
  ): void {
    this.rows = structuredClone(sample.receivedPackages);
    this.reasons = structuredClone(sample.packageWeightReasons);
    this.hasGoodsReceipt = hasGoodsReceipt;
  }

  receivedPackages(goodsReceiptId: string): Promise<ReceivedPackages | null> {
    if (!this.hasGoodsReceipt(goodsReceiptId)) return Promise.resolve(null);
    const rows = structuredClone(this.rows);
    return Promise.resolve({ goodsReceiptId, rows, reasonsMissing: reasonsMissingOf(rows) });
  }

  packageWeightReasons(): Promise<PackageWeightReasons> {
    return Promise.resolve({ rows: structuredClone(this.reasons) });
  }

  recordPackageWeight(command: RecordPackageWeightInput): Promise<PackageWeightWriteResult> {
    const parsed = recordPackageWeightSchema.safeParse(command);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const failure = fail(
        { code: 'WRITE-001', message: issue?.message ?? purchasingMessages.reasonRequired },
        issue?.path.join('.'),
      );
      return Promise.resolve(failure);
    }
    return Promise.resolve(this.weigh(parsed.data));
  }

  private weigh(input: RecordPackageWeightInput): PackageWeightWriteResult {
    const payloadKey = JSON.stringify(input);
    const replay = this.weighings.get(input.commandId);
    if (replay) {
      return replay.payloadKey === payloadKey
        ? { ok: true, weighing: replay.result }
        : fail(purchasingCommandErrors.idempotencyConflict);
    }
    const row = this.rows.find((candidate) => candidate.packageId === input.packageId);
    if (!this.hasGoodsReceipt(input.goodsReceiptId) || !row) {
      return fail(packageWeightErrors.packageNotOnReceipt, 'packageId');
    }
    const weighed = weighPackage({
      row,
      input,
      reasons: this.reasons,
      weighingId: nextId(WEIGHING_ID_PREFIX, this.nextWeighing),
      by: receivingSamplePeople.counter,
      now: new Date(),
    });
    if (!weighed.ok) return weighed;
    this.nextWeighing += 1;
    row.weighing = weighed.weighing;
    const result = {
      commandId: input.commandId,
      goodsReceiptId: input.goodsReceiptId,
      packageId: input.packageId,
      weighingId: weighed.weighing.weighingId,
      result: weighed.weighing.result,
    };
    this.weighings.set(input.commandId, { payloadKey, result });
    return { ok: true, weighing: result };
  }
}
