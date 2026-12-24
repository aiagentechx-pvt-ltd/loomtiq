import { Logger } from '@nestjs/common';
import { RECEIPT_PRUNE_BATCH_SIZE } from '@loomtiq/write';

export interface ReceiptPrunerDeps {
  /** Every tenant that may hold receipts. */
  readonly tenants: () => Promise<readonly string[]>;
  /** Deletes at most `limit` of the tenant's expired receipts and returns how many went. */
  readonly pruneBatch: (tenantId: string, limit: number) => Promise<number>;
  /** Most receipts one tenant loses in one pass; the next pass continues. */
  readonly maxRowsPerTenant: number;
}

export interface ReceiptPruneSummary {
  readonly deleted: number;
  readonly failedTenants: readonly string[];
}

const logger = new Logger('receipt-prune');

/**
 * Deletes every tenant's expired command receipts, one batch per transaction. A tenant that
 * fails is reported with its id and the pass goes on. A tenant with more expired rows than
 * the pass allows is continued by the next pass. Pruning writes no audit rows, so the log
 * holds counts only.
 */
export class ReceiptPruner {
  private stopping = false;

  constructor(private readonly deps: ReceiptPrunerDeps) {}

  /** Ends the pass in flight after its current batch, and makes later passes do nothing. */
  stop(): void {
    this.stopping = true;
  }

  async runOnce(): Promise<ReceiptPruneSummary> {
    let deleted = 0;
    const failedTenants: string[] = [];
    let tenants: readonly string[];
    try {
      tenants = await this.deps.tenants();
    } catch (error) {
      logger.error(`Receipt pruning could not read the tenant list. ${describe(error)}`);
      return { deleted, failedTenants };
    }
    for (const tenantId of tenants) {
      if (this.stopping) {
        break;
      }
      try {
        deleted += await this.pruneTenant(tenantId);
      } catch (error) {
        failedTenants.push(tenantId);
        logger.error(`Receipt pruning failed for tenant ${tenantId}. ${describe(error)}`);
      }
    }
    logger.log(
      `Pruned ${deleted} expired command receipts, ${failedTenants.length} tenants failed.`,
    );
    return { deleted, failedTenants };
  }

  private async pruneTenant(tenantId: string): Promise<number> {
    let deleted = 0;
    while (deleted < this.deps.maxRowsPerTenant && !this.stopping) {
      const limit = Math.min(RECEIPT_PRUNE_BATCH_SIZE, this.deps.maxRowsPerTenant - deleted);
      const count = await this.deps.pruneBatch(tenantId, limit);
      deleted += count;
      if (count < limit) {
        return deleted;
      }
    }
    if (deleted >= this.deps.maxRowsPerTenant) {
      logger.warn(
        `Receipt pruning stopped at its limit of ${this.deps.maxRowsPerTenant} for tenant ${tenantId}; the next pass continues.`,
      );
    }
    return deleted;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
