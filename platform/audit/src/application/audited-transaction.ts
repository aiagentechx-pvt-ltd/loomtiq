import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type UntrustedRequestScope,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { type ActorType } from '../domain/constants';
import { AuditSessionError } from '../domain/errors';
import { assertActorLabel, assertUuid, isUuid } from '../domain/values';
import { readAuditSetting, setAuditSession } from '../session.sql-escape';

export interface AuditActor {
  readonly type: ActorType;
  readonly id: string;
  readonly label: string;
}

export async function withAuditedTransaction<T>(
  db: AppDatabase,
  auth: VerifiedAuthContext,
  resolver: ScopeResolver,
  actor: AuditActor,
  run: (tx: AppDatabase, changeSetId: string) => Promise<T>,
  request?: UntrustedRequestScope,
): Promise<T> {
  assertUuid(actor.id, 'actor id');
  const label = assertActorLabel(actor.label);
  const changeSetId = uuidv7();
  return withScopedTransaction(
    db,
    auth,
    resolver,
    async (tx) => {
      await setAuditSession(tx, {
        changeSetId,
        actorType: actor.type,
        actorId: actor.id,
        actorLabel: label,
      });
      return run(tx, changeSetId);
    },
    request,
  );
}

export async function currentChangeSetId(tx: AppDatabase): Promise<string> {
  const value = await readAuditSetting(tx, 'app.change_set_id');
  if (!value || !isUuid(value)) {
    throw new AuditSessionError('The transaction has no change set.');
  }
  return value;
}
