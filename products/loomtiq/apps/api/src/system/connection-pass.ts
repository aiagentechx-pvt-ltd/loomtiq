import { Logger } from '@nestjs/common';
import type { WriteCaller } from '@loomtiq/write';
import type { PassJob } from './pass-worker';
import { systemWriteCaller, type SystemEnv, type SystemPurpose } from './system-caller';

export interface ConnectionJob {
  readonly purpose: SystemPurpose;
  /** The connections of the caller's tenant that have work. */
  readonly connectionIds: (caller: WriteCaller) => Promise<readonly string[]>;
  readonly runConnection: (
    caller: WriteCaller,
    pass: { readonly connectionId: string; readonly stop: AbortSignal },
  ) => Promise<unknown>;
}

/**
 * Runs a job for each connection of each tenant, one after the other, as the job's own system
 * actor. A failure is logged with the id of the tenant or connection, and the pass goes on.
 */
export class ConnectionPass implements PassJob {
  private readonly stopping = new AbortController();
  private readonly logger: Logger;

  constructor(
    private readonly env: SystemEnv,
    private readonly tenants: () => Promise<readonly string[]>,
    private readonly job: ConnectionJob,
  ) {
    this.logger = new Logger(job.purpose.name);
  }

  /** Ends the pass after what it is doing now, and makes later passes do nothing. */
  stop(): void {
    this.stopping.abort();
  }

  async runOnce(): Promise<void> {
    for (const tenantId of await this.tenants()) {
      await this.attempt(`tenant ${tenantId}`, () => this.runTenant(tenantId));
    }
  }

  private async runTenant(tenantId: string): Promise<void> {
    const caller = await systemWriteCaller(this.env, this.job.purpose, tenantId);
    for (const connectionId of await this.job.connectionIds(caller)) {
      await this.attempt(`connection ${connectionId} of tenant ${tenantId}`, () =>
        this.job.runConnection(caller, { connectionId, stop: this.stopping.signal }),
      );
    }
  }

  private async attempt(subject: string, work: () => Promise<unknown>): Promise<void> {
    if (this.stopping.signal.aborted) {
      return;
    }
    try {
      await work();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`The pass failed for ${subject}. ${reason}`);
    }
  }
}
