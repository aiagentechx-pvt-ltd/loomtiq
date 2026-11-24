import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { WriteStamp } from '@loomtiq/write';
import { stampInsert, stampUpdate } from '@loomtiq/write';
import { settingValue } from './schema';

export type SettingRow = typeof settingValue.$inferSelect;

export interface ValueKey {
  readonly groupKey: string;
  readonly attributeKey: string;
  readonly subjectKey: string;
  readonly scopeUnitId: string;
}

/** Rows of one group and subject at the given scopes, any dates. Tenant isolation is row-level security. */
export async function listRows(
  tx: AppDatabase,
  groupKey: string,
  subjectKey: string,
  scopeUnitIds: readonly string[],
): Promise<SettingRow[]> {
  if (scopeUnitIds.length === 0) {
    return [];
  }
  return tx
    .select()
    .from(settingValue)
    .where(
      and(
        eq(settingValue.groupKey, groupKey),
        eq(settingValue.subjectKey, subjectKey),
        inArray(settingValue.scopeUnitId, [...scopeUnitIds]),
      ),
    );
}

/** The row with the latest start at one scope, or null. */
export async function findLatest(tx: AppDatabase, key: ValueKey): Promise<SettingRow | null> {
  const rows = await tx
    .select()
    .from(settingValue)
    .where(
      and(
        eq(settingValue.groupKey, key.groupKey),
        eq(settingValue.attributeKey, key.attributeKey),
        eq(settingValue.subjectKey, key.subjectKey),
        eq(settingValue.scopeUnitId, key.scopeUnitId),
      ),
    )
    .orderBy(desc(settingValue.validFrom))
    .limit(1);
  return rows[0] ?? null;
}

export interface NewValue extends ValueKey {
  readonly id: string;
  readonly scopeLevel: string;
  readonly value: unknown;
  readonly locked: boolean;
  readonly validFrom: string;
}

export async function insertValue(
  tx: AppDatabase,
  input: NewValue,
  stamp: WriteStamp,
): Promise<SettingRow> {
  const [row] = await tx
    .insert(settingValue)
    .values({ ...input, ...stampInsert(stamp), version: 1 })
    .returning();
  if (!row) {
    throw new Error('The setting value was not returned after insert.');
  }
  return row;
}

/** Match `version` in the WHERE clause. Returns null when someone else saved first. */
export async function updateValue(
  tx: AppDatabase,
  existing: SettingRow,
  changes: { value?: unknown; locked?: boolean; validTo?: string | null },
  stamp: WriteStamp,
): Promise<SettingRow | null> {
  const [row] = await tx
    .update(settingValue)
    .set({ ...changes, ...stampUpdate(stamp) })
    .where(and(eq(settingValue.id, existing.id), eq(settingValue.version, existing.version)))
    .returning();
  return row ?? null;
}
