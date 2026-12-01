import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/**
 * The raw SQL of the posting path (CTO office review). Every value is a bound parameter; the
 * table and column names are fixed text. Callers run it inside the command's transaction as the
 * application role, so the row-level policies apply.
 *
 * `increaseBalance` is raw because the atomic `qty_base = qty_base + excluded.qty_base` upsert,
 * with its version bump, cannot be written cleanly with the query builder (design 6.13 and 8,
 * step 5). Stripe is always 0 until INV-T04.
 */
export interface BalanceIncrease {
  readonly tenantId: string;
  readonly branchId: string;
  readonly stockKeyId: string;
  /** A decimal string in the item's base unit. */
  readonly qtyBase: string;
  readonly actorId: string;
  readonly at: Date;
}

/** Adds to the balance of a stock key, creating the row when there is none. Returns the new quantity. */
export async function increaseBalance(tx: AppDatabase, input: BalanceIncrease): Promise<string> {
  const result = await tx.execute<{ qty_base: string }>(sql`
    insert into inventory.balance
      (tenant_id, branch_id, stock_key_id, stripe, qty_base, reserved_base, version,
       created_at, created_by, updated_at, updated_by)
    values (${input.tenantId}, ${input.branchId}, ${input.stockKeyId}, 0, ${input.qtyBase}::numeric, 0, 1,
            ${input.at}, ${input.actorId}, ${input.at}, ${input.actorId})
    on conflict (tenant_id, stock_key_id, stripe)
    do update set qty_base    = inventory.balance.qty_base + excluded.qty_base,
                  version     = inventory.balance.version + 1,
                  updated_at  = excluded.updated_at,
                  updated_by  = excluded.updated_by
    returning qty_base
  `);
  const row = result.rows[0];
  if (!row) {
    throw new Error(`The balance of stock key ${input.stockKeyId} was not written.`);
  }
  return row.qty_base;
}
