import {
  AUDIT_ACTIONS,
  ACTOR_TYPES,
  DEFAULT_HISTORY_LIMIT,
  MAX_HISTORY_LIMIT,
  type ActorType,
  type AuditAction,
} from './constants';
import { AuditInputError } from './errors';
import type { AuditValue } from './values';
import { assertEntityName, assertModuleName, assertUuid } from './values';

export interface HistoryQuery {
  readonly module: string;
  readonly entity: string;
  readonly entityId: string;
  readonly cursor?: string;
  readonly limit?: string | number;
}

export interface HistoryEntry {
  readonly id: string;
  readonly changeSetId: string;
  readonly occurredAt: string;
  readonly actorType: ActorType;
  readonly actorId: string;
  readonly actorLabel: string;
  readonly branchId: string | null;
  readonly action: AuditAction;
  readonly fieldName: string;
  readonly before: AuditValue | null;
  readonly after: AuditValue | null;
}

export interface HistoryPage {
  readonly items: HistoryEntry[];
  readonly nextCursor: string | null;
}

export function parseHistoryLimit(value: string | number | undefined): number {
  if (value === undefined || value === '') {
    return DEFAULT_HISTORY_LIMIT;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_HISTORY_LIMIT) {
    throw new AuditInputError(`limit must be an integer from 1 to ${MAX_HISTORY_LIMIT}.`);
  }
  return parsed;
}

export function assertHistoryTarget(
  query: Pick<HistoryQuery, 'module' | 'entity' | 'entityId'>,
): void {
  assertModuleName(query.module);
  assertEntityName(query.entity, 'entity');
  assertUuid(query.entityId, 'entityId');
}

export function isActorType(value: string): value is ActorType {
  return (ACTOR_TYPES as readonly string[]).includes(value);
}

export function isAuditAction(value: string): value is AuditAction {
  return (AUDIT_ACTIONS as readonly string[]).includes(value);
}
