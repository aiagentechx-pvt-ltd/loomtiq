import { eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { party } from './schema';

export interface PartyRecord {
  id: string;
  code: string;
  name: string;
  role: string;
  active: boolean;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export async function findParty(tx: AppDatabase, id: string): Promise<PartyRecord | null> {
  const rows = await tx.select().from(party).where(eq(party.id, id)).limit(1);
  return rows[0] ?? null;
}

export function findPartiesByIds(tx: AppDatabase, ids: readonly string[]): Promise<PartyRecord[]> {
  return tx
    .select()
    .from(party)
    .where(inArray(party.id, [...ids]));
}

export async function insertParty(
  tx: AppDatabase,
  input: { id: string; code: string; name: string; role: string; stamp: WriteStamp },
): Promise<void> {
  await tx.insert(party).values({
    id: input.id,
    ...stampInsert({ ...input.stamp, version: 1 }),
    code: input.code,
    name: input.name,
    role: input.role,
    active: true,
  });
}
