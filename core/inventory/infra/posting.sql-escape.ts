import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';

/**
 * The raw SQL of the posting path (CTO office review). Every value is a bound parameter; the
 * table and column names are fixed text. Callers run it inside the command's transaction as the
 * application role, so the row-level policies apply.
 *
 * Three statements are raw, and only these three. Each takes many stock keys at once and row locks
 * in stock key id order. Stripe is always 0 until INV-T04.
 *
 * `increaseBalances` adds to many balances, for a posting that only adds stock.
 *
 * `lockOrCreateBalances` takes every lock of a posting that takes stock as well (#529).
 *
 * `changeBalances` then writes what that posting, or a change of holds, does to each balance.
 */
interface BalanceWriter {
  readonly tenantId: string;
  readonly branchId: string;
  readonly actorId: string;
  readonly at: Date;
}

/** A statement of this many rows stays far under the driver's parameter limit. */
const MAX_BALANCE_ROWS_PER_STATEMENT = 1000;

interface BalanceIncreaseRow {
  readonly stockKeyId: string;
  readonly qtyBase: string;
  readonly lineCount: number;
}

export interface BalanceIncreases extends BalanceWriter {
  /**
   * One row per stock key, already summed and sorted by stock key id. `lineCount` is how many
   * lines touched the key: it is the version of a new row and what an existing row's version rises by.
   */
  readonly rows: readonly BalanceIncreaseRow[];
}

/**
 * Adds to the balances of many stock keys in one statement per 1,000 keys, for a posting that
 * only adds stock. It is raw because the atomic `qty_base = qty_base + excluded.qty_base` upsert, with
 * its version bump by the line count, cannot be written cleanly with the query builder.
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

/**
 * Locks the balance of every stock key, in stock key id order, and makes a row of zero for a key that
 * has none. One statement does both, so an existing and a new key are taken in one order: a new row
 * made after the locks could wait for a posting that waits for this one.
 *
 * It is raw because the query builder cannot insert from `unnest`. `where false` is what locks: on a
 * conflict PostgreSQL locks the row, then tests the condition and writes nothing. A new row starts at
 * version 0, and `changeBalances` or `increaseBalances` raises it to the number of lines.
 */
export async function lockOrCreateBalances(
  tx: AppDatabase,
  input: BalanceWriter & { readonly stockKeyIds: readonly string[] },
): Promise<void> {
  await tx.execute(sql`
    insert into inventory.balance
      (tenant_id, branch_id, stock_key_id, stripe, qty_base, reserved_base, version,
       created_at, created_by, updated_at, updated_by)
    select ${input.tenantId}::uuid, ${input.branchId}::uuid, wanted.stock_key_id, 0, 0, 0, 0,
           ${input.at}::timestamptz, ${input.actorId}::uuid, ${input.at}::timestamptz, ${input.actorId}::uuid
      from unnest(${sql.param([...input.stockKeyIds])}::uuid[]) as wanted (stock_key_id)
     order by wanted.stock_key_id
    on conflict (tenant_id, stock_key_id, stripe)
    do update set version = inventory.balance.version
     where false
  `);
}

export interface BalanceChange {
  readonly stockKeyId: string;
  /** Decimal strings in the item's base unit, added to the stored quantities; may be negative. */
  readonly onHandChange: string;
  readonly reservedChange: string;
  /** How many lines touched the key: what its version rises by. */
  readonly lineCount: number;
}

/**
 * Adds one summed change to each balance. The caller has locked the rows and checked every line
 * against them. It is raw because the check and the update of many rows must be one statement, each
 * row with its own values: the database still refuses to take stock that is not free, or to let go
 * of more than is reserved, if a caller is wrong. Then nothing can be trusted, and it throws.
 */
export async function changeBalances(
  tx: AppDatabase,
  input: BalanceWriter & { readonly rows: readonly BalanceChange[] },
): Promise<void> {
  const { rows } = input;
  const stockKeyIds = sql.param(rows.map((row) => row.stockKeyId));
  const result = await tx.execute<{ stock_key_id: string }>(sql`
    update inventory.balance as balance
       set qty_base      = balance.qty_base + change.on_hand,
           reserved_base = balance.reserved_base + change.reserved,
           version       = balance.version + change.line_count,
           updated_at    = ${input.at},
           updated_by    = ${input.actorId}
      from unnest(
             ${stockKeyIds}::uuid[],
             ${sql.param(rows.map((row) => row.onHandChange))}::numeric[],
             ${sql.param(rows.map((row) => row.reservedChange))}::numeric[],
             ${sql.param(rows.map((row) => row.lineCount))}::integer[]
           ) as change (stock_key_id, on_hand, reserved, line_count)
     where balance.tenant_id    = ${input.tenantId}
       and balance.stock_key_id = any(${stockKeyIds}::uuid[])
       and balance.stock_key_id = change.stock_key_id
       and balance.branch_id    = ${input.branchId}
       and balance.stripe       = 0
       and (change.on_hand - change.reserved >= 0
            or balance.qty_base + change.on_hand - balance.reserved_base - change.reserved >= 0)
       and (change.reserved >= 0 or balance.reserved_base + change.reserved >= 0)
    returning balance.stock_key_id
  `);
  const changed = new Set(result.rows.map((row) => row.stock_key_id));
  const missed = rows.find((row) => !changed.has(row.stockKeyId));
  if (missed) {
    throw new Error(
      `The balance of stock key ${missed.stockKeyId} did not take the change of ${missed.onHandChange} on hand and ${missed.reservedChange} reserved.`,
    );
  }
}
