import { z } from 'zod';
import type { AuditActor, AuditField } from '@loomtiq/audit';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { PermissionCatalogue } from '@loomtiq/auth';
import { verifiedAuthOnly, type ScopeResolver } from '@loomtiq/tenancy';
import {
  executeWrite,
  type AuditedRow,
  type VersionedRecord,
  type WriteCommand,
} from '@loomtiq/write';
import {
  defaultSessionPolicy,
  liveOtherSessions,
  type SessionEnd,
  type SessionPolicy,
} from '../domain/session-state';
import {
  deleteEndedSessionsBefore,
  deleteOpenSessions,
  deleteSession,
  endLiveSessionsOfChannel,
  endSession,
  insertSession,
  listOpenSessions,
  lockSession,
  lockSessionScreen,
  lockUserRow,
  unlockSessionScreen,
  type SessionRecord,
} from '../infra/repository';
import { endTokensAtIam } from './iam-sign-in-end';
import type { IdentityDirectory } from './identity';

/** The application client of a browser session: the web app. The field app uses bearer tokens and has no session. */
export const WEB_CHANNEL = 'web';

/** The cookie lives this long, so an ended session is kept this long to answer its next call. */
export const SESSION_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** A heartbeat within this of the last one is not written. The shortest idle limit is a minute. */
export const HEARTBEAT_MIN_GAP_MS = 5_000;

/** How long a policy read is reused, so a request does not wait on IAM for a value that rarely changes. */
export const POLICY_CACHE_MS = 30_000;

/** How long the last policy read is still used while IAM cannot be reached. After it, requests fail closed. */
export const POLICY_STALE_LIMIT_MS = 15 * 60_000;

/** What a change that ends a session needs besides the session store: IAM, to end the tokens it held. */
export interface SessionEndDeps extends SessionDeps {
  readonly identity: IdentityDirectory;
  /** The refresh token a stored session holds, or null when it cannot be read. */
  readonly refreshTokenOf: (session: SessionRecord) => string | null;
  readonly report?: (message: string) => void;
}

export interface SessionDeps {
  readonly db: AppDatabase;
  readonly catalogue: PermissionCatalogue;
  readonly resolver: ScopeResolver;
  readonly now: () => Date;
}

/** Who the audit rows name. The code is the actor's label. */
export interface SessionSubject {
  tenantId: string;
  userId: string;
  loginId: string;
}

/**
 * The session values of the customer's policy, read at the customer level through the
 * identity port. A read is reused for `POLICY_CACHE_MS`. When IAM cannot be reached the last value
 * read is used for at most `POLICY_STALE_LIMIT_MS`; with none, or an older one, there is nothing safe
 * to judge a session by, so the error goes up and the request fails closed.
 */
export class SessionPolicyReader {
  private readonly cache = new Map<string, { at: number; policy: SessionPolicy }>();

  constructor(
    private readonly identity: IdentityDirectory,
    private readonly now: () => Date,
  ) {}

  async read(tenantId: string): Promise<SessionPolicy> {
    const cached = this.cache.get(tenantId);
    const at = this.now().getTime();
    if (cached && at - cached.at < POLICY_CACHE_MS && at >= cached.at) {
      return cached.policy;
    }
    try {
      const level = await this.identity.readPolicy({ organizationId: tenantId, application: null });
      const number = (name: string, fallback: number): number => {
        const value = level.values[name]?.value;
        return typeof value === 'number' ? value : fallback;
      };
      const flag = (name: string, fallback: boolean): boolean => {
        const value = level.values[name]?.value;
        return typeof value === 'boolean' ? value : fallback;
      };
      const policy: SessionPolicy = {
        idleMinutes: number('idleMinutes', defaultSessionPolicy.idleMinutes),
        absoluteHours: number('absoluteHours', defaultSessionPolicy.absoluteHours),
        warnSeconds: number('warnSeconds', defaultSessionPolicy.warnSeconds),
        singleSessionPerChannel: flag(
          'singleSessionPerChannel',
          defaultSessionPolicy.singleSessionPerChannel,
        ),
        keepSignedInAllowed: flag('keepSignedInAllowed', defaultSessionPolicy.keepSignedInAllowed),
      };
      this.cache.set(tenantId, { at, policy });
      return policy;
    } catch (error) {
      if (cached && at >= cached.at && at - cached.at < POLICY_STALE_LIMIT_MS) {
        return cached.policy;
      }
      throw error;
    }
  }
}

/** Raised inside a write to roll it back when another request already made the same change. */
class AlreadyDone extends Error {}

interface SessionEventRecord extends VersionedRecord {
  rows: readonly AuditedRow[];
}

/**
 * One change to a session and the audit rows that say so, in one transaction. `apply` returns false
 * when another request made the change first: nothing is kept, so the event is recorded once.
 * The caller is the server acting for the person on their own session; it holds no permission, and
 * the write touches only their own session rows. Its corporate assignment is only there to write
 * those rows and their audit entries: it grants nothing and is never used to read other data.
 */
async function writeSessionEvent(
  deps: SessionDeps,
  who: SessionSubject,
  apply: (tx: AppDatabase) => Promise<{ done: boolean; rows: readonly AuditedRow[] }>,
): Promise<boolean> {
  const auth = verifiedAuthOnly({
    tenantId: who.tenantId,
    userId: who.userId,
    assignment: { level: 'corporate' },
  });
  const actor: AuditActor = { type: 'user', id: who.userId, label: who.loginId };
  const command: WriteCommand<Record<string, never>, SessionEventRecord> = {
    module: 'access',
    entity: 'session',
    permission: { kind: 'internal', allow: () => Promise.resolve() },
    schema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const result = await apply(session.tx);
      if (!result.done) {
        throw new AlreadyDone();
      }
      return {
        id: uuidv7(),
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.actor.label,
        rows: result.rows,
      };
    },
    auditedRows: (_session, record) => record.rows,
    toData: () => null,
  };
  try {
    await executeWrite(
      {
        db: deps.db,
        catalogue: deps.catalogue,
        resolver: deps.resolver,
        auth,
        granted: new Set(),
        scope: null,
        actor,
      },
      command,
      {},
    );
    return true;
  } catch (error) {
    if (error instanceof AlreadyDone) {
      return false;
    }
    throw error;
  }
}

function row(
  entity: string,
  entityId: string,
  who: SessionSubject,
  fields: readonly AuditField[],
): AuditedRow {
  return {
    entity,
    entityId,
    action: 'insert',
    branchId: null,
    fields: [{ field: 'user_id', after: who.userId }, ...fields],
  };
}

const channelField = (channel: string): AuditField => ({ field: 'channel', after: channel });

/**
 * Starts a browser session. The user's row is locked first, so two sign-ins of one person take
 * turns. With `singleSessionPerChannel` the live sessions of this channel end as `replaced` (each
 * one audited as a `session-termination`) and the new one starts; otherwise they stay. Once the
 * new session is stored, the refresh tokens the replaced sessions held end at IAM.
 */
export async function startSession(
  deps: SessionEndDeps,
  who: SessionSubject,
  input: {
    sessionId: string;
    refreshTokenSeal: string;
    idTokenSeal: string;
    accessExpiresAt: Date;
    channel: string;
    keepSignedIn: boolean;
    singleSessionPerChannel: boolean;
  },
): Promise<void> {
  let replacedRefreshTokens: string[] = [];
  await writeSessionEvent(deps, who, async (tx) => {
    const at = deps.now();
    await lockUserRow(tx, who.userId);
    replacedRefreshTokens = await refreshTokensToReplace(deps, tx, { ...who, ...input });
    const replaced = input.singleSessionPerChannel
      ? await endLiveSessionsOfChannel(tx, {
          userId: who.userId,
          channel: input.channel,
          reason: 'replaced',
          at,
        })
      : [];
    await insertSession(tx, {
      id: input.sessionId,
      tenantId: who.tenantId,
      userId: who.userId,
      refreshTokenSeal: input.refreshTokenSeal,
      idTokenSeal: input.idTokenSeal,
      accessExpiresAt: input.accessExpiresAt,
      channel: input.channel,
      keepSignedIn: input.keepSignedIn,
      at,
    });
    await deleteEndedSessionsBefore(tx, new Date(at.getTime() - SESSION_COOKIE_MAX_AGE_MS));
    return {
      done: true,
      rows: [
        row('session_start', input.sessionId, who, [
          channelField(input.channel),
          { field: 'keep_signed_in', after: input.keepSignedIn },
        ]),
        ...replaced.map((id) =>
          row('session_termination', id, who, [
            { field: 'reason', after: 'replaced' },
            channelField(input.channel),
          ]),
        ),
      ],
    };
  });
  await endTokensAtIam(deps, who, { refreshTokens: replacedRefreshTokens, reason: 'replaced' });
}

/** The refresh tokens the sessions this sign-in replaces hold. Read before they end: ending empties them. */
async function refreshTokensToReplace(
  deps: SessionEndDeps,
  tx: AppDatabase,
  input: { userId: string; channel: string; singleSessionPerChannel: boolean },
): Promise<string[]> {
  if (!input.singleSessionPerChannel) {
    return [];
  }
  const open = await listOpenSessions(tx, input.userId);
  return refreshTokensHeldBy(
    deps,
    open.filter((session) => session.channel === input.channel),
  );
}

function refreshTokensHeldBy(deps: SessionEndDeps, sessions: readonly SessionRecord[]): string[] {
  return sessions
    .map((session) => deps.refreshTokenOf(session))
    .filter((token): token is string => token !== null);
}

/**
 * `logout`: the person signed out. The session row goes with the event, once, and then the refresh
 * token it held ends at IAM. The token is read from the locked row: a refresh in flight holds that
 * lock until it has stored the new token, and one that comes later finds no session.
 */
export async function recordLogout(
  deps: SessionEndDeps,
  who: SessionSubject,
  session: SessionRecord,
): Promise<void> {
  let refreshTokens: string[] = [];
  await writeSessionEvent(deps, who, async (tx) => {
    const locked = await lockSession(tx, session.id, who.userId);
    if (!locked) {
      return { done: false, rows: [] };
    }
    refreshTokens = refreshTokensHeldBy(deps, [locked]);
    await deleteSession(tx, session.id);
    return {
      done: true,
      rows: [row('session_logout', session.id, who, [channelField(session.channel)])],
    };
  });
  await endTokensAtIam(deps, who, { refreshTokens, reason: 'signed-out' });
}

/**
 * `session-termination`: idle time or the absolute lifetime ended the session. Once, whoever notices
 * first; that request then ends the refresh token at IAM, read from the locked row as at sign-out.
 */
export async function recordExpiry(
  deps: SessionEndDeps,
  who: SessionSubject,
  session: SessionRecord,
  reason: Exclude<SessionEnd, 'replaced'>,
): Promise<boolean> {
  let refreshTokens: string[] = [];
  const ended = await writeSessionEvent(deps, who, async (tx) => {
    const locked = await lockSession(tx, session.id, who.userId);
    refreshTokens = locked ? refreshTokensHeldBy(deps, [locked]) : [];
    return {
      done: await endSession(tx, session.id, reason, deps.now()),
      rows: [
        row('session_termination', session.id, who, [
          { field: 'reason', after: reason },
          channelField(session.channel),
        ]),
      ],
    };
  });
  if (ended) {
    await endTokensAtIam(deps, who, { refreshTokens, reason });
  }
  return ended;
}

/**
 * `activity`: the screen locked after idle time. A heartbeat is never an event. Only changes of
 * state are: the requirements' "activity" is what the person did with their session that matters later,
 * which is the screen locking and the password that unlocked it.
 */
export function recordLock(
  deps: SessionDeps,
  who: SessionSubject,
  session: SessionRecord,
): Promise<boolean> {
  return writeSessionEvent(deps, who, async (tx) => ({
    done: await lockSessionScreen(tx, session.id, deps.now()),
    rows: [row('session_lock', session.id, who, [channelField(session.channel)])],
  }));
}

/** `activity`: the password unlocked the screen. */
export function recordUnlock(
  deps: SessionDeps,
  who: SessionSubject,
  session: SessionRecord,
  client: { ip: string; userAgent: string | null },
): Promise<boolean> {
  return writeSessionEvent(deps, who, async (tx) => ({
    done: await unlockSessionScreen(tx, session.id, deps.now()),
    rows: [
      row('session_unlock', session.id, who, [
        channelField(session.channel),
        { field: 'client_ip', after: client.ip },
        ...(client.userAgent === null ? [] : [{ field: 'user_agent', after: client.userAgent }]),
      ]),
    ],
  }));
}

/** The reason a session ended because its person ended their other sessions. */
export const ENDED_BY_USER = 'ended-by-user';

/** What ending the other sessions needs from the caller, besides the person. */
export interface EndOthersInput {
  /** The browser session making the request, which stays. Null for a bearer request: all end. */
  keepSessionId: string | null;
  /** That session's refresh token, which IAM keeps. */
  keepRefreshToken: string | null;
  policy: SessionPolicy;
  /** The refresh token a stored session holds, or null when it cannot be read. */
  refreshTokenOf: (session: SessionRecord) => string | null;
}

/**
 * The user's other sign-ins, as `endOtherSessions` sees them: the live browser sessions it would
 * remove, and the refresh tokens of every other unended browser session, which IAM leaves out of
 * its own count so that no sign-in counts twice.
 */
export async function otherSessionsOf(
  tx: AppDatabase,
  userId: string,
  input: EndOthersInput,
  now: Date,
): Promise<{ live: SessionRecord[]; browserRefreshTokens: string[] }> {
  const open = await listOpenSessions(tx, userId);
  return {
    live: liveOtherSessions(open, input.keepSessionId, input.policy, now),
    browserRefreshTokens: open
      .filter((session) => session.id !== input.keepSessionId)
      .map((session) => input.refreshTokenOf(session))
      .filter((token): token is string => token !== null),
  };
}

/**
 * `POST /auth/sessions/end-others`, as a password change ends them: the
 * user's other live browser sessions are removed, then IAM ends every other session and refresh
 * token. Each one is a `session-termination` with the reason `ended-by-user`, written in the same
 * transaction. IAM is last, so its failure rolls the rest back. IAM writes on its own connection,
 * so a failure after it and before the audit row is stored would leave tokens ended without rows.
 * Returns how many ended; nothing to end is 0 and writes nothing.
 */
export async function endOtherSessions(
  deps: SessionDeps & { readonly identity: IdentityDirectory },
  who: SessionSubject,
  input: EndOthersInput,
): Promise<number> {
  let ended = 0;
  await writeSessionEvent(deps, who, async (tx) => {
    await lockUserRow(tx, who.userId);
    const found = await otherSessionsOf(tx, who.userId, input, deps.now());
    const removed = new Set(
      await deleteOpenSessions(
        tx,
        who.userId,
        found.live.map((session) => session.id),
      ),
    );
    const sessions = found.live.filter((session) => removed.has(session.id));
    const tokens = await deps.identity.endOtherSessions({
      organizationId: who.tenantId,
      userId: who.userId,
      keepRefreshToken: input.keepRefreshToken,
      browserRefreshTokens: found.browserRefreshTokens,
    });
    const rows = [
      ...sessions.map((session) =>
        row('session_termination', session.id, who, [
          { field: 'reason', after: ENDED_BY_USER },
          channelField(session.channel),
        ]),
      ),
      ...tokens.endedRefreshTokenIds.map((id) =>
        row('session_termination', id, who, [{ field: 'reason', after: ENDED_BY_USER }]),
      ),
    ];
    ended = rows.length;
    return { done: rows.length > 0, rows };
  });
  return ended;
}
