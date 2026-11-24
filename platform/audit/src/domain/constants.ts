export const AUDIT_RECORD_HISTORY_READ = 'audit.record_history.read';

/** JSON encoding of one before or after value. */
export const MAX_AUDIT_VALUE_BYTES = 8192;

export const DEFAULT_HISTORY_LIMIT = 50;

export const MAX_HISTORY_LIMIT = 100;

/** Actor labels, module names, entity names, and field names. */
export const MAX_NAME_LENGTH = 200;

/**
 * `user` is a person of the tenant, `integrator` another system sending data, `system` a server
 * process acting on its own (for example an event consumer), and `operator` a platform operations
 * person acting on a tenant (for example changing its plan).
 */
export const ACTOR_TYPES = ['user', 'integrator', 'system', 'operator'] as const;

export type ActorType = (typeof ACTOR_TYPES)[number];

export const AUDIT_ACTIONS = ['insert', 'update', 'delete'] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
