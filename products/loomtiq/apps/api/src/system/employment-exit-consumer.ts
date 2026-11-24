import { Logger } from '@nestjs/common';
import { permissionKey } from '@loomtiq/auth';
import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import {
  blockExitedUser,
  userExitEdit,
  type IdentityDirectory,
  type UserDeactivatedHook,
} from '@loomtiq/access';
import {
  claimEmploymentEvents,
  employmentEventEdit,
  findEmployeeSummaryById,
  markEmploymentEventProcessed,
  type EmploymentEventView,
  type WorkforceWriteDeps,
} from '@loomtiq/workforce';
import { systemContext, systemPurpose, type SystemEnv, type SystemPurpose } from './system-caller';

/** The audit actor id of the exit consumer. Never change it: audit rows name it. */
export const EMPLOYMENT_EXIT_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2105';

const EXIT_KEYS = [permissionKey(employmentEventEdit), permissionKey(userExitEdit)];

export interface ExitConsumerDeps extends SystemEnv {
  readonly identity: IdentityDirectory;
  /** Every tenant that may have events. Product tables show nothing until a tenant is set. */
  readonly tenants: () => Promise<readonly string[]>;
  readonly onUserDeactivated?: UserDeactivatedHook;
  /** A problem an operator must act on. */
  readonly report?: (message: string) => void;
  /** An IAM call that takes longer than this fails, so the claim does not wait on it. */
  readonly iamTimeoutMs?: number;
}

export interface ExitRunSummary {
  readonly processed: number;
  readonly failed: number;
}

const logger = new Logger('employment-exit');

/**
 * Turns a Workforce status change into blocked ERP access. For each unprocessed
 * `workforce.employment_event` of every tenant, oldest first:
 *
 * - `inactive`, and the employee is still not active now: deactivate the
 *   `access.app_user` with the same employee code (its browser sessions end),
 *   disable the IAM login, then mark the event processed. With no ERP user, an
 *   IAM login with that employee code is still disabled.
 * - `inactive`, but Workforce has made the employee active again since: the event is
 *   stale. It is only marked processed.
 * - `active`: nothing is re-enabled. An administrator does that on the Users screen.
 *   The event is only marked processed.
 *
 * Each event runs in one transaction that starts by locking the row with
 * `FOR UPDATE SKIP LOCKED`, so two API instances never take the same event.
 * The access write and the mark commit together. If the IAM call fails the
 * whole transaction rolls back, the event stays unprocessed, and a later run
 * tries again. Every write is audited under the system actor. `stop()` ends a
 * pass after the event in flight.
 */
export class EmploymentExitConsumer {
  private readonly purpose: SystemPurpose;
  private readonly identity: IdentityDirectory;
  private stopping = false;

  constructor(private readonly deps: ExitConsumerDeps) {
    this.purpose = systemPurpose(deps.catalogue, {
      id: EMPLOYMENT_EXIT_ACTOR_ID,
      name: 'employment exit',
      keys: EXIT_KEYS,
    });
    this.identity = withTimeout(deps.identity, deps.iamTimeoutMs ?? 10_000);
  }

  /** Ends the pass in flight after its current event, and makes later passes do nothing. */
  stop(): void {
    this.stopping = true;
  }

  /** One pass over every tenant. A failure in one tenant does not stop the others. */
  async runOnce(): Promise<ExitRunSummary> {
    let processed = 0;
    let failed = 0;
    for (const tenantId of await this.deps.tenants()) {
      if (this.stopping) {
        break;
      }
      try {
        const result = await this.runTenant(tenantId);
        processed += result.processed;
        failed += result.failed;
      } catch (error) {
        failed += 1;
        this.report(`Employment exit could not read the events of tenant ${tenantId}.`, error);
      }
    }
    return { processed, failed };
  }

  private async runTenant(tenantId: string): Promise<ExitRunSummary> {
    const skip = new Set<string>();
    let processed = 0;
    while (!this.stopping) {
      const claim: { id: string | null } = { id: null };
      try {
        const done = await withTenantTransaction(
          this.deps.db,
          { tenantId, userId: this.purpose.id, branchIds: [], companyIds: [] },
          async (tx) => {
            const [event] = await claimEmploymentEvents(tx, { limit: 1, excludeIds: [...skip] });
            if (!event) {
              return false;
            }
            // Known before anything else is read, so a failure below skips this event only.
            claim.id = event.id;
            await this.handle({ ...this.deps, db: tx }, tx, tenantId, event);
            return true;
          },
        );
        if (!done) {
          break;
        }
        processed += 1;
      } catch (error) {
        const claimedId = claim.id;
        if (claimedId === null) {
          throw error;
        }
        // Rolled back: the event stays unprocessed. Skip it for this pass so it does not hold up the rest.
        skip.add(claimedId);
        this.report(`Employment exit failed for event ${claimedId} of tenant ${tenantId}.`, error);
      }
    }
    return { processed, failed: skip.size };
  }

  private async handle(
    env: SystemEnv,
    tx: AppDatabase,
    tenantId: string,
    event: EmploymentEventView,
  ): Promise<void> {
    const context = systemContext(env, this.purpose, tenantId);
    const employee = await findEmployeeSummaryById(tx, event.employeeId);
    if (!employee) {
      throw new Error(`Employment event ${event.id} names an employee that cannot be read.`);
    }
    // The current status decides, not the event's: an exit Workforce has since undone blocks nothing.
    if (event.toStatus === 'inactive' && employee.status !== 'active') {
      await blockExitedUser(
        {
          ...context,
          identity: this.identity,
          report: (message) => {
            this.reportText(message);
          },
          ...(this.deps.onUserDeactivated
            ? { onUserDeactivated: this.deps.onUserDeactivated }
            : {}),
        },
        { employeeCode: employee.code, workforceStatus: 'inactive', eventId: event.id },
      );
    }
    const workforce: WorkforceWriteDeps = context;
    await markEmploymentEventProcessed(workforce, event.id);
  }

  private report(message: string, error: unknown): void {
    this.reportText(`${message} ${error instanceof Error ? error.message : String(error)}`);
  }

  private reportText(text: string): void {
    if (this.deps.report) {
      this.deps.report(text);
    } else {
      logger.error(text);
    }
  }
}

/** Every IAM call the consumer makes fails after `ms`, so a claimed event never waits on IAM. */
function withTimeout(identity: IdentityDirectory, ms: number): IdentityDirectory {
  const bounded = <T>(call: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`IAM did not answer within ${ms} ms.`));
      }, ms);
      call.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  return {
    ...identity,
    revokeSessions: (userId) => bounded(identity.revokeSessions(userId)),
    disableLogin: (userId) => bounded(identity.disableLogin(userId)),
    enableLogin: (userId) => bounded(identity.enableLogin(userId)),
    findLoginUserId: (input) => bounded(identity.findLoginUserId(input)),
  };
}
