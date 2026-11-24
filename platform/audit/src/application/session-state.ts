import { readSessionSetting, type AppDatabase } from '@loomtiq/db';
import { ACTOR_TYPES, type ActorType } from '../domain/constants';
import { AuditSessionError } from '../domain/errors';
import { isUuid } from '../domain/values';
import { readAuditSetting } from '../session.sql-escape';

export interface OpenAuditSession {
  readonly tenantId: string;
  readonly changeSetId: string;
  readonly actorType: ActorType;
  readonly actorId: string;
  readonly actorLabel: string;
  readonly branchIds: readonly string[];
}

export async function readOpenAuditSession(tx: AppDatabase): Promise<OpenAuditSession> {
  const tenantId = blankToNull(await readSessionSetting(tx, 'app.tenant_id'));
  const changeSetId = await readAuditSetting(tx, 'app.change_set_id');
  const actorType = await readAuditSetting(tx, 'app.actor_type');
  const actorId = await readAuditSetting(tx, 'app.actor_id');
  const actorLabel = await readAuditSetting(tx, 'app.actor_label');
  if (!tenantId || !isUuid(tenantId)) {
    throw new AuditSessionError('The transaction has no tenant.');
  }
  if (!changeSetId || !isUuid(changeSetId)) {
    throw new AuditSessionError('The transaction has no change set.');
  }
  if (!actorType || !(ACTOR_TYPES as readonly string[]).includes(actorType)) {
    throw new AuditSessionError('The transaction has no actor.');
  }
  if (!actorId || !isUuid(actorId)) {
    throw new AuditSessionError('The transaction has no actor.');
  }
  if (!actorLabel) {
    throw new AuditSessionError('The transaction has no actor.');
  }
  return {
    tenantId,
    changeSetId,
    actorType: actorType as ActorType,
    actorId,
    actorLabel,
    branchIds: parseBranchIds(blankToNull(await readSessionSetting(tx, 'app.branch_ids'))),
  };
}

export async function readHistoryTenant(tx: AppDatabase): Promise<string | null> {
  const tenantId = blankToNull(await readSessionSetting(tx, 'app.tenant_id'));
  if (!tenantId || !isUuid(tenantId)) {
    return null;
  }
  return tenantId;
}

function blankToNull(value: string | null): string | null {
  if (value === null || value === '') {
    return null;
  }
  return value;
}

function parseBranchIds(value: string | null): string[] {
  if (!value) {
    return [];
  }
  const ids = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  for (const id of ids) {
    if (!isUuid(id)) {
      throw new AuditSessionError('The transaction branch list is not a list of UUIDs.');
    }
  }
  return ids;
}
