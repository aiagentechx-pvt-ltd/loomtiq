import type { CrosswalkRepository, ImportJobRepository, ImportRowRepository } from './ports';

export interface CommitRowInput {
  tenantId: string;
  jobId: string;
  entity: string;
  rowNumber: number;
  /**
   * `<jobId>:<rowNumber>`, the same on every attempt. `commitRow` must treat it as an
   * idempotency key so a row sent again after a crash is not written twice.
   */
  idempotencyKey: string;
  legacyKey?: string;
  values: Record<string, unknown>;
}

/** Writes one row through the product's write pipeline and returns the new record id. A throw marks the row failed. */
export type CommitRow = (input: CommitRowInput) => Promise<{ id: string }>;

export interface CommitDeps {
  jobs: ImportJobRepository;
  rows: ImportRowRepository;
  crosswalk: CrosswalkRepository;
  commitRow: CommitRow;
}

export interface CommitOptions {
  tenantId: string;
  jobId: string;
  /** Rows per call. Defaults to 100. */
  batchSize?: number;
  /** Continue after this row number. `commitAll` manages it. */
  afterRowNumber?: number;
  /** Also try rows that failed before. Off by default. */
  retryFailed?: boolean;
  /** Commit the valid rows even when some rows are invalid. Off by default. */
  allowPartial?: boolean;
}

export interface CommitBatchResult {
  processed: number;
  committed: number;
  failed: number;
  lastRowNumber: number;
  /** True when no row is left to try after this batch. */
  done: boolean;
}

/**
 * Commit one batch of rows in row order. Plain async function for a durable workflow to
 * call repeatedly (pass `lastRowNumber` back as `afterRowNumber`); it starts no timers.
 * Committed rows are never selected again, and a row left `committing` by a crash is
 * re-sent with the same idempotency key.
 */
export async function commitBatch(deps: CommitDeps, options: CommitOptions): Promise<CommitBatchResult> {
  const { tenantId, jobId, batchSize = 100, afterRowNumber = 0, retryFailed = false, allowPartial = false } = options;
  const job = await deps.jobs.get(tenantId, jobId);
  if (!job) throw new Error(`Import job ${jobId} not found.`);
  if (job.status === 'staged') throw new Error(`Import job ${jobId} has not been validated.`);
  if (afterRowNumber === 0) {
    const invalid = await deps.rows.listRows(tenantId, jobId, { statuses: ['invalid'], limit: 1 });
    if (invalid.length > 0 && !allowPartial) {
      throw new Error(`Import job ${jobId} has invalid rows. Fix the file or pass allowPartial.`);
    }
  }
  if (job.status === 'validated') await deps.jobs.update(tenantId, jobId, { status: 'committing' });

  const pending = await deps.rows.listRows(tenantId, jobId, {
    statuses: retryFailed ? ['committing', 'valid', 'failed'] : ['committing', 'valid'],
    afterRowNumber,
    limit: batchSize,
  });
  let committed = 0;
  let failed = 0;
  for (const row of pending) {
    if (row.legacyKey) {
      const mapped = await deps.crosswalk.get(tenantId, job.entity, row.legacyKey);
      if (mapped && mapped.jobId !== jobId) {
        failed += 1;
        await deps.rows.updateRow(tenantId, jobId, row.rowNumber, {
          status: 'failed',
          error: `Legacy key "${row.legacyKey}" was already imported as ${mapped.newId}.`,
        });
        continue;
      }
    }
    await deps.rows.updateRow(tenantId, jobId, row.rowNumber, { status: 'committing' });
    let id: string;
    try {
      ({ id } = await deps.commitRow({
        tenantId,
        jobId,
        entity: job.entity,
        rowNumber: row.rowNumber,
        idempotencyKey: `${jobId}:${row.rowNumber}`,
        ...(row.legacyKey ? { legacyKey: row.legacyKey } : {}),
        values: row.values,
      }));
    } catch (error) {
      failed += 1;
      await deps.rows.updateRow(tenantId, jobId, row.rowNumber, { status: 'failed', error: (error as Error).message });
      continue;
    }
    if (row.legacyKey) await deps.crosswalk.put(tenantId, { entity: job.entity, legacyKey: row.legacyKey, newId: id, jobId });
    await deps.rows.updateRow(tenantId, jobId, row.rowNumber, { status: 'committed', newId: id });
    committed += 1;
  }

  const done = pending.length < batchSize;
  if (done) {
    const failedLeft = await deps.rows.listRows(tenantId, jobId, { statuses: ['failed'], limit: 1 });
    await deps.jobs.update(tenantId, jobId, { status: failedLeft.length > 0 ? 'committed_with_errors' : 'committed' });
  }
  return {
    processed: pending.length,
    committed,
    failed,
    lastRowNumber: pending.at(-1)?.rowNumber ?? afterRowNumber,
    done,
  };
}

/** Run `commitBatch` until the job is done. A durable workflow would call `commitBatch` per step instead. */
export async function commitAll(deps: CommitDeps, options: CommitOptions): Promise<CommitBatchResult> {
  const total: CommitBatchResult = { processed: 0, committed: 0, failed: 0, lastRowNumber: options.afterRowNumber ?? 0, done: false };
  while (!total.done) {
    const r = await commitBatch(deps, { ...options, afterRowNumber: total.lastRowNumber });
    total.processed += r.processed;
    total.committed += r.committed;
    total.failed += r.failed;
    total.lastRowNumber = r.lastRowNumber;
    total.done = r.done;
  }
  return total;
}

export interface PlannedJob {
  jobId: string;
  entity: string;
  /** Entities that must be committed first. */
  dependsOn?: string[];
}

/** Order jobs so every entity follows the entities it depends on. Throws on a cycle. Stable for independent jobs. */
export function orderJobsForCommit(jobs: PlannedJob[]): PlannedJob[] {
  const ordered: PlannedJob[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const byEntity = new Map(jobs.map((j) => [j.entity, j]));
  const visit = (job: PlannedJob): void => {
    const s = state.get(job.entity);
    if (s === 'done') return;
    if (s === 'visiting') throw new Error(`Circular dependency involving "${job.entity}".`);
    state.set(job.entity, 'visiting');
    for (const dep of job.dependsOn ?? []) {
      const next = byEntity.get(dep);
      if (next) visit(next);
    }
    state.set(job.entity, 'done');
    ordered.push(job);
  };
  jobs.forEach(visit);
  return ordered;
}
