import { and, eq } from 'drizzle-orm';
import { pgSchema, text, timestamp } from 'drizzle-orm/pg-core';
import type { TestDatabase } from '@loomtiq/testing';

/** The app role's `lock_timeout` is 3 s (`APP_ROLE_TIMEOUTS` in `@loomtiq/db`). */
export const LOCK_TIMEOUT_MS = 3_000;
const POSTGRES_LOCK_NOT_AVAILABLE = '55P03';

export function percentile(values: readonly number[], fraction: number): number {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * fraction) - 1)] ?? 0;
}

function seconds(milliseconds: number): string {
  return (milliseconds / 1000).toFixed(2);
}

/** `p95 (n)` in seconds, or a dash when nothing was measured. */
export function p95Cell(values: readonly number[]): string {
  return values.length === 0 ? '-' : `${seconds(percentile(values, 0.95))} (n ${values.length})`;
}

export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const line = (cells: readonly string[]) =>
    cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(' | ');
  return [
    line(header),
    widths.map((width) => '-'.repeat(width)).join('-+-'),
    ...rows.map(line),
  ].join('\n');
}

export function isLockTimeout(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  if ('code' in error && error.code === POSTGRES_LOCK_NOT_AVAILABLE) {
    return true;
  }
  return 'cause' in error && isLockTimeout(error.cause);
}

export async function timed<Result>(run: () => Promise<Result>): Promise<{
  result: Result;
  ms: number;
}> {
  const started = performance.now();
  const result = await run();
  return { result, ms: performance.now() - started };
}

export function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

const tableStatistics = pgSchema('pg_catalog').table('pg_stat_user_tables', {
  schemaName: text('schemaname').notNull(),
  tableName: text('relname').notNull(),
  lastAutoAnalyze: timestamp('last_autoanalyze', { withTimezone: true, mode: 'date' }),
});

const STATISTICS_POLL_MS = 1_000;
/** Autovacuum looks at a database once a minute by default; this allows three rounds. */
const STATISTICS_WAIT_MS = 180_000;

/**
 * Waits until autovacuum has analysed `stock_key`. Without statistics the foreign-key check on it
 * can read every key of the branch for each inserted line, so the times would measure a database in
 * its first minute and not the size of the count (#704).
 */
export async function waitForStockKeyStatistics(database: TestDatabase): Promise<void> {
  const deadline = performance.now() + STATISTICS_WAIT_MS;
  while (performance.now() < deadline) {
    const [statistics] = await database.app
      .select({ lastAutoAnalyze: tableStatistics.lastAutoAnalyze })
      .from(tableStatistics)
      .where(
        and(
          eq(tableStatistics.schemaName, 'inventory'),
          eq(tableStatistics.tableName, 'stock_key'),
        ),
      );
    if (statistics?.lastAutoAnalyze) {
      return;
    }
    await sleep(STATISTICS_POLL_MS);
  }
  throw new Error(
    `inventory.stock_key was not analysed within ${STATISTICS_WAIT_MS} ms. Check that autovacuum is on.`,
  );
}

export interface BackgroundPostings {
  /** Latency of each posting, labelled with the phase that was running when it started. */
  readonly samples: { phase: string; ms: number }[];
  setPhase(phase: string): void;
  stop(): Promise<void>;
}

/** Runs `post` in a loop on `workers` lanes until stopped, timing each call. */
export function startBackgroundPostings(
  workers: number,
  post: (lane: number) => Promise<unknown>,
): BackgroundPostings {
  const samples: { phase: string; ms: number }[] = [];
  let phase = 'idle';
  let running = true;
  const lanes = Array.from({ length: workers }, async (_unused, lane) => {
    while (running) {
      const startedIn = phase;
      const { ms } = await timed(() => post(lane));
      samples.push({ phase: startedIn, ms });
    }
  });
  return {
    samples,
    setPhase: (next) => {
      phase = next;
    },
    stop: async () => {
      running = false;
      await Promise.all(lanes);
    },
  };
}
