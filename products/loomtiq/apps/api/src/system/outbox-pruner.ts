import { Logger } from '@nestjs/common';
import type { OutboxPruningResult } from '@loomtiq/inventory';
import type { PassJob } from './pass-worker';

export interface OutboxPrunerDeps {
  /** Every tenant that may hold outbox events. */
  readonly tenants: () => Promise<readonly string[]>;
  /** Deletes the tenant's old events that no connection needs, up to the limit of a pass. */
  readonly pruneTenant: (tenantId: string, stop: AbortSignal) => Promise<OutboxPruningResult>;
}

const logger = new Logger('outbox-prune');

/**
 * Deletes every tenant's old outbox events that no connection needs any more. A tenant that fails is
 * logged with its id, and the pass goes on.
 */
export class OutboxPruner implements PassJob {
  private readonly stopping = new AbortController();

  constructor(private readonly deps: OutboxPrunerDeps) {}

  /** Ends the pass after its current batch, and makes later passes do nothing. */
  stop(): void {
    this.stopping.abort();
  }

  async runOnce(): Promise<void> {
    for (const tenantId of await this.deps.tenants()) {
      if (this.stopping.signal.aborted) {
        return;
      }
      try {
        logPruning(tenantId, await this.deps.pruneTenant(tenantId, this.stopping.signal));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        logger.error(`Outbox pruning failed for tenant ${tenantId}. ${reason}`);
      }
    }
  }
}

/** Says nothing of a tenant without old events, or every pass would write a line for each tenant. */
function logPruning(
  tenantId: string,
  { deleted, kept, stoppedAtLimit }: OutboxPruningResult,
): void {
  if (deleted > 0 || kept > 0) {
    logger.log(
      `Deleted ${deleted} old outbox events of tenant ${tenantId}, kept ${kept} that a connection still needs.`,
    );
  }
  if (stoppedAtLimit) {
    logger.warn(
      `Outbox pruning stopped at its limit for tenant ${tenantId}; the next pass continues.`,
    );
  }
}
