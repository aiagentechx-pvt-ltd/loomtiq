import type { AuditActor } from '@loomtiq/audit';
import type { PermissionCatalogue } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import type { SessionPolicy } from '../domain/session-state';
import {
  deleteEndedSessionsBefore,
  listEndedHoldingToken,
  listOpenStartedBy,
  type SessionPage,
} from '../infra/repository';
import { withAccessTransaction } from '../infra/transaction';
import type { IdentityDirectory } from './identity';
import { endTokensOf, heldRefreshToken, type SessionEndDeps } from './iam-sign-in-end';
import { SESSION_COOKIE_MAX_AGE_MS, SessionPolicyReader, storeExpiry } from './session-lifecycle';

const PAGE_SIZE = 100;

const HOUR_MS = 3_600_000;

/** After this many failures in a row IAM is taken to be down, and the rest waits for the next pass. */
const MAX_FAILURES_IN_A_ROW = 3;

export interface SessionEndPassDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly identity: IdentityDirectory;
  readonly sessionKey: Buffer;
  /** The system actor of the audit rows. The reads of a tenant run as its id. */
  readonly actor: AuditActor;
  /** The tenants of this product. */
  readonly tenants: () => Promise<readonly string[]>;
  readonly report: (message: string) => void;
  readonly now?: () => Date;
}

/**
 * Ends what no request ended: sessions past their longest time that nobody used again, and the
 * refresh tokens of ended sessions that IAM did not end, because it failed or the server stopped in
 * between. Two replicas may run it together: an end is stored once, and ending a token again is
 * harmless.
 */
export class SessionEndPass {
  private readonly lifecycle: SessionEndDeps;
  private readonly policies: SessionPolicyReader;
  private stopping = false;

  constructor(private readonly deps: SessionEndPassDeps) {
    const now = deps.now ?? (() => new Date());
    this.policies = new SessionPolicyReader(deps.identity, now);
    this.lifecycle = {
      db: deps.db,
      catalogue: deps.catalogue,
      resolver: deps.resolver,
      identity: deps.identity,
      refreshTokenOf: (session) => heldRefreshToken(session, deps.sessionKey),
      report: deps.report,
      actor: deps.actor,
      now,
    };
  }

  /** Lets the pass that is running stop after the session it is on. */
  stop(): void {
    this.stopping = true;
  }

  /** One pass over every tenant. A tenant that fails is reported and does not hold up the others. */
  async runOnce(): Promise<void> {
    for (const tenantId of await this.deps.tenants()) {
      if (this.stopping) {
        return;
      }
      try {
        await this.expireUnused(tenantId);
        await this.endLeftTokens(tenantId);
        await this.dropOldRows(tenantId);
      } catch (error) {
        this.reportFailure(`The session pass failed for tenant ${tenantId}`, error);
      }
    }
  }

  /** Stores the end of the open sessions past their longest time, each with its audit event. */
  private async expireUnused(tenantId: string): Promise<void> {
    const policy = await this.policies.read(tenantId);
    const startedBy = newestExpired(policy, this.lifecycle.now());
    const expired = this.inPages(
      tenantId,
      (tx, page) => listOpenStartedBy(tx, startedBy, page),
      ({ session }) => session.id,
    );
    for await (const { session, employeeCode } of expired) {
      const who = { tenantId, userId: session.userId, loginId: employeeCode };
      try {
        await storeExpiry(this.lifecycle, who, { session, reason: 'absolute' });
      } catch (error) {
        this.reportFailure(`The end of session ${session.id} could not be stored`, error);
      }
    }
  }

  /** Ends the refresh tokens that ended sessions still hold, those of `expireUnused` included. */
  private async endLeftTokens(tenantId: string): Promise<void> {
    let failuresInARow = 0;
    const holding = this.inPages(tenantId, listEndedHoldingToken, (session) => session.id);
    for await (const session of holding) {
      const who = { tenantId, userId: session.userId };
      const isEnded = await endTokensOf(this.lifecycle, who, {
        sessions: [session],
        reason: session.endedReason ?? 'ended',
      });
      failuresInARow = isEnded ? 0 : failuresInARow + 1;
      if (failuresInARow === MAX_FAILURES_IN_A_ROW) {
        return;
      }
    }
  }

  private async dropOldRows(tenantId: string): Promise<void> {
    const before = new Date(this.lifecycle.now().getTime() - SESSION_COOKIE_MAX_AGE_MS);
    await this.inTenant(tenantId, (tx) => deleteEndedSessionsBefore(tx, before));
  }

  /** Every row of a listing in id order, a page at a time, until the pass is told to stop. */
  private async *inPages<Row>(
    tenantId: string,
    list: (tx: AppDatabase, page: SessionPage) => Promise<Row[]>,
    idOf: (row: Row) => string,
  ): AsyncGenerator<Row> {
    let afterId: string | null = null;
    for (;;) {
      const page: SessionPage = { afterId, limit: PAGE_SIZE };
      const rows = await this.inTenant(tenantId, (tx) => list(tx, page));
      for (const row of rows) {
        if (this.stopping) {
          return;
        }
        yield row;
        afterId = idOf(row);
      }
      if (rows.length < PAGE_SIZE) {
        return;
      }
    }
  }

  private reportFailure(what: string, error: unknown): void {
    this.deps.report(`${what}: ${error instanceof Error ? error.message : String(error)}`);
  }

  private inTenant<T>(tenantId: string, run: (tx: AppDatabase) => Promise<T>): Promise<T> {
    const { db, resolver, actor } = this.deps;
    return withAccessTransaction(db, { tenantId, userId: actor.id }, resolver, run);
  }
}

/** A session that began at or before this instant is past its longest time at `now`. */
function newestExpired(policy: SessionPolicy, now: Date): Date {
  return new Date(now.getTime() - policy.absoluteHours * HOUR_MS);
}
