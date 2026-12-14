import { sql, type SQL } from 'drizzle-orm';

const SETTINGS = [
  'app.change_set_id',
  'app.actor_type',
  'app.actor_id',
  'app.actor_label',
] as const;

export type AuditSetting = (typeof SETTINGS)[number];

type SettingExecutor = {
  execute(query: SQL): PromiseLike<{ rows: Array<{ value: string | null }> }>;
};

export async function setAuditSession(
  executor: SettingExecutor,
  input: {
    changeSetId: string;
    actorType: string;
    actorId: string;
    actorLabel: string;
  },
): Promise<void> {
  await executor.execute(sql`
    select
      set_config('app.change_set_id', ${input.changeSetId}, true),
      set_config('app.actor_type', ${input.actorType}, true),
      set_config('app.actor_id', ${input.actorId}, true),
      set_config('app.actor_label', ${input.actorLabel}, true)
  `);
}

export async function readAuditSetting(
  executor: SettingExecutor,
  name: AuditSetting,
): Promise<string | null> {
  if (!SETTINGS.includes(name)) {
    throw new Error(`Unknown audit session setting ${name}.`);
  }
  const result = await executor.execute(sql`select current_setting(${name}, true) as value`);
  const value = result.rows[0]?.value;
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return value;
}

export interface AuditSessionSettings {
  readonly tenantId: string | null;
  readonly changeSetId: string | null;
  readonly actorType: string | null;
  readonly actorId: string | null;
  readonly actorLabel: string | null;
  readonly branchIds: string | null;
}

type AuditSessionRow = {
  tenant_id: string | null;
  change_set_id: string | null;
  actor_type: string | null;
  actor_id: string | null;
  actor_label: string | null;
  branch_ids: string | null;
};

type AuditSessionExecutor = {
  execute(query: SQL): PromiseLike<{ rows: AuditSessionRow[] }>;
};

/** Reads the six session settings of an audit append in one statement. A blank setting reads as null. */
export async function readAuditSessionSettings(
  executor: AuditSessionExecutor,
): Promise<AuditSessionSettings> {
  const result = await executor.execute(sql`
    select
      current_setting('app.tenant_id', true) as tenant_id,
      current_setting('app.change_set_id', true) as change_set_id,
      current_setting('app.actor_type', true) as actor_type,
      current_setting('app.actor_id', true) as actor_id,
      current_setting('app.actor_label', true) as actor_label,
      current_setting('app.branch_ids', true) as branch_ids
  `);
  const row = result.rows[0];
  return {
    tenantId: blankToNull(row?.tenant_id),
    changeSetId: blankToNull(row?.change_set_id),
    actorType: blankToNull(row?.actor_type),
    actorId: blankToNull(row?.actor_id),
    actorLabel: blankToNull(row?.actor_label),
    branchIds: blankToNull(row?.branch_ids),
  };
}

function blankToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return value;
}
