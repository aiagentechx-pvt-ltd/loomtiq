import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import type { ImportRowRepository, RowStatus } from './ports';

export interface ControlTotalSpec {
  /** Label shown in the report, for example "Opening stock value". */
  name: string;
  /** Decimal field of the staged rows to add up. */
  field: string;
  /** Total the legacy system reports, as a decimal string. */
  expected?: string;
}

export interface ControlTotalResult {
  name: string;
  /** Sum over every source row that has a value. */
  sourceTotal: string;
  /** Sum over rows that were committed. */
  committedTotal: string;
  difference: string;
  expected?: string;
  matchesExpected?: boolean;
  ok: boolean;
}

export interface ReconciliationReport {
  counts: { source: number; committed: number } & Record<Exclude<RowStatus, 'committed'>, number>;
  controlTotals: ControlTotalResult[];
  /** True when every source row is committed and every control total ties out. */
  ok: boolean;
}

/**
 * Compare source rows with committed rows: row counts, then exact decimal control totals.
 * Totals are added as decimal strings, never as numbers.
 */
export async function reconcileJob(
  repo: ImportRowRepository,
  tenantId: string,
  jobId: string,
  controls: ControlTotalSpec[] = [],
): Promise<ReconciliationReport> {
  const rows = await repo.listRows(tenantId, jobId);
  const counts = { source: rows.length, committed: 0, valid: 0, invalid: 0, committing: 0, failed: 0 };
  for (const r of rows) counts[r.status] += 1;

  const controlTotals = controls.map((c): ControlTotalResult => {
    let sourceTotal = '0';
    let committedTotal = '0';
    for (const r of rows) {
      const v = r.values[c.field];
      if (typeof v !== 'string') continue;
      sourceTotal = addDecimal(sourceTotal, v);
      if (r.status === 'committed') committedTotal = addDecimal(committedTotal, v);
    }
    const matchesExpected = c.expected === undefined ? undefined : compareDecimal(sourceTotal, c.expected) === 0;
    return {
      name: c.name,
      sourceTotal,
      committedTotal,
      difference: subtractDecimal(sourceTotal, committedTotal),
      ...(c.expected === undefined ? {} : { expected: c.expected, matchesExpected }),
      ok: compareDecimal(sourceTotal, committedTotal) === 0 && matchesExpected !== false,
    };
  });
  return {
    counts,
    controlTotals,
    ok: counts.source === counts.committed && controlTotals.every((c) => c.ok),
  };
}
