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
