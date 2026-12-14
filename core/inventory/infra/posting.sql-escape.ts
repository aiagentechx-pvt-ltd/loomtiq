import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/**
 * The raw SQL of the posting path (CTO office review). Every value is a bound parameter; the
 * table and column names are fixed text. Callers run it inside the command's transaction as the
 * application role, so the row-level policies apply.
 *
 * Five statements are raw, and only these five.
 *
 * `increaseBalance` is raw because the atomic `qty_base = qty_base + excluded.qty_base` upsert,
 * with its version bump, cannot be written cleanly with the query builder (design 6.13 and 8,
 * step 5). Stripe is always 0 until INV-T04.
 *
 * `increaseBalances` is the same upsert for many keys at once, for a posting that only adds stock.
 *
 * `decreaseBalanceUnreserved` is raw because the condition and the update must be one atomic
 * statement, so two callers cannot both take the last stock, with no explicit lock (design 6.13).
 *
 * `reserveBalance` is raw for the same reason: holding stock for a request line must check the
 * unreserved quantity and raise `reserved_base` in one statement, so reserved never exceeds
 * on-hand when two allocations race (MRI-T07).
 *
 * `unreserveBalance` is raw because the guard and the update must be one statement: letting a
 * hold go may never take `reserved_base` below zero, which would mean the ledger and the
 * reservations disagree (MRI-T08).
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

/** A statement of this many rows stays far under the driver's parameter limit. */
const MAX_BALANCE_ROWS_PER_STATEMENT = 1000;

interface BalanceIncreaseRow {
  readonly stockKeyId: string;
  readonly qtyBase: string;
  readonly lineCount: number;
}

export interface BalanceIncreases {
  readonly tenantId: string;
  readonly branchId: string;
  readonly actorId: string;
  readonly at: Date;
  /**
   * One row per stock key, already summed and sorted by stock key id. `lineCount` is how many
   * lines touched the key: it is the version of a new row and what an existing row's version rises by.
   */
  readonly rows: readonly BalanceIncreaseRow[];
}

/**
 * Adds to the balances of many stock keys in one statement per 1,000 keys, for a posting that
 * only adds stock. It is raw for the same reason as `increaseBalance`: the atomic upsert with its
 * version bump (here by the line count) cannot be written cleanly with the query builder.
 * PostgreSQL locks the rows of a multi-row upsert in VALUES order, so the caller's stock key id
 * order is the lock order (ADR-0029 D5). Callers sum per key first: a key twice in one statement
 * would fail.
 */
export async function increaseBalances(tx: AppDatabase, input: BalanceIncreases): Promise<void> {
  for (let start = 0; start < input.rows.length; start += MAX_BALANCE_ROWS_PER_STATEMENT) {
    const chunk = input.rows.slice(start, start + MAX_BALANCE_ROWS_PER_STATEMENT);
    const values = chunk.map(
      (row) => sql`
        (${input.tenantId}, ${input.branchId}, ${row.stockKeyId}, 0, ${row.qtyBase}::numeric, 0,
         ${row.lineCount}, ${input.at}, ${input.actorId}, ${input.at}, ${input.actorId})`,
    );
    await tx.execute(sql`
      insert into inventory.balance
        (tenant_id, branch_id, stock_key_id, stripe, qty_base, reserved_base, version,
         created_at, created_by, updated_at, updated_by)
      values ${sql.join(values, sql`, `)}
      on conflict (tenant_id, stock_key_id, stripe)
      do update set qty_base    = inventory.balance.qty_base + excluded.qty_base,
                    version     = inventory.balance.version + excluded.version,
                    updated_at  = excluded.updated_at,
                    updated_by  = excluded.updated_by
    `);
  }
}

export interface BalanceDecrease {
  readonly tenantId: string;
  readonly branchId: string;
  readonly stockKeyId: string;
  /** A decimal string in the item's base unit. */
  readonly qtyBase: string;
  readonly actorId: string;
  readonly at: Date;
}

/**
 * Takes from the unreserved part of a balance. Null when the condition fails (not enough unreserved
 * stock, or no row), so the caller refuses with `insufficient_stock`.
 */
export async function decreaseBalanceUnreserved(
  tx: AppDatabase,
  input: BalanceDecrease,
): Promise<string | null> {
  const result = await tx.execute<{ qty_base: string }>(sql`
    update inventory.balance
       set qty_base   = qty_base - ${input.qtyBase}::numeric,
           version    = version + 1,
           updated_at = ${input.at},
           updated_by = ${input.actorId}
     where tenant_id    = ${input.tenantId}
       and stock_key_id = ${input.stockKeyId}
       and branch_id    = ${input.branchId}
       and stripe       = 0
       and qty_base - reserved_base - ${input.qtyBase}::numeric >= 0
    returning qty_base
  `);
  return result.rows[0]?.qty_base ?? null;
}

export interface BalanceReservation {
  readonly tenantId: string;
  readonly branchId: string;
  readonly stockKeyId: string;
  /** A decimal string in the item's base unit. */
  readonly qtyBase: string;
  readonly actorId: string;
  readonly at: Date;
}

/**
 * Holds part of the unreserved balance. Returns the new reserved quantity, or null when the
 * condition fails (not enough unreserved stock, or no row), so the caller refuses with
 * `insufficient_stock`.
 */
export async function reserveBalance(
  tx: AppDatabase,
  input: BalanceReservation,
): Promise<string | null> {
  const result = await tx.execute<{ reserved_base: string }>(sql`
    update inventory.balance
       set reserved_base = reserved_base + ${input.qtyBase}::numeric,
           version       = version + 1,
           updated_at    = ${input.at},
           updated_by    = ${input.actorId}
     where tenant_id    = ${input.tenantId}
       and stock_key_id = ${input.stockKeyId}
       and branch_id    = ${input.branchId}
       and stripe       = 0
       and qty_base - reserved_base - ${input.qtyBase}::numeric >= 0
    returning reserved_base
  `);
  return result.rows[0]?.reserved_base ?? null;
}

/**
 * Lets go of a hold. Returns the new reserved quantity, or null when it would fall below zero (or
 * there is no row); the caller then throws, because the balance and the reservations disagree.
 */
export async function unreserveBalance(
  tx: AppDatabase,
  input: BalanceReservation,
): Promise<string | null> {
  const result = await tx.execute<{ reserved_base: string }>(sql`
    update inventory.balance
       set reserved_base = reserved_base - ${input.qtyBase}::numeric,
           version       = version + 1,
           updated_at    = ${input.at},
           updated_by    = ${input.actorId}
     where tenant_id    = ${input.tenantId}
       and stock_key_id = ${input.stockKeyId}
       and branch_id    = ${input.branchId}
       and stripe       = 0
       and reserved_base - ${input.qtyBase}::numeric >= 0
    returning reserved_base
  `);
  return result.rows[0]?.reserved_base ?? null;
}
