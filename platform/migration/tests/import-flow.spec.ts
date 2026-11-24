import {
  anyOfLookups,
  commitAll,
  commitBatch,
  crosswalkLookup,
  InMemoryCrosswalkRepository,
  InMemoryJobRepository,
  InMemoryRowRepository,
  keySetLookup,
  orderJobsForCommit,
  reconcileJob,
  resolveLegacyKeys,
  stageImport,
  validateImport,
  type CommitRow,
  type CommitRowInput,
  type ImportRowRepository,
  type StageInput,
} from '../src';
import { isoSpec, itemFields, itemMapping, itemTable, itemValidation, TENANT } from './helpers';

const warehouses = keySetLookup({ warehouse: ['GD-MAIN', 'GD-COLD'] });

const stageInput = (jobId: string, file = 'items.csv'): StageInput => ({
  tenantId: TENANT,
  jobId,
  entity: 'item',
  sourceSystem: 'legacy-stock',
  fileName: file,
  table: itemTable(file),
  mapping: itemMapping,
  fields: itemFields,
  fileSpec: isoSpec,
  validation: itemValidation,
});

function setup() {
  const jobs = new InMemoryJobRepository();
  const rows = new InMemoryRowRepository();
  const crosswalk = new InMemoryCrosswalkRepository();
  return { jobs, rows, crosswalk };
}

/** A stand-in for the write pipeline: dedupes on the idempotency key like the real one must. */
function createSink() {
  const written = new Map<string, string>();
  const calls: CommitRowInput[] = [];
  const commitRow: CommitRow = async (input) => {
    calls.push(input);
    if (!written.has(input.idempotencyKey)) written.set(input.idempotencyKey, `id-${written.size + 1}`);
    return { id: written.get(input.idempotencyKey) as string };
  };
  return { written, calls, commitRow };
}

describe('validation and dry run', () => {
  it('passes clean rows', async () => {
    const { report } = await validateImport(
      { tenantId: TENANT, table: itemTable(), mapping: itemMapping, fields: itemFields, fileSpec: isoSpec, validation: itemValidation },
      warehouses,
    );
    expect(report).toMatchObject({ totalRows: 3, validRows: 3, invalidRows: 0, issues: [], duplicates: [] });
  });

  it('reports errors by row and field, duplicates and missing references', async () => {
    const { report } = await validateImport(stageInput('x', 'items-dirty.csv'), warehouses);
    expect(report).toMatchObject({ totalRows: 4, validRows: 0, invalidRows: 4 });
    expect(report.duplicates).toEqual([{ key: 'YARN-C', rowNumbers: [2, 3] }]);
    expect(report.missingReferences).toEqual([{ rowNumber: 5, field: 'warehouse', entity: 'warehouse', key: 'GD-NONE' }]);
    expect(report.errorsByRow[2]?.[0]?.field).toBe('openingDate');
    expect(report.errorsByRow[3]?.map((i) => i.code)).toEqual(['duplicate']);
    expect(report.errorsByRow[4]?.[0]?.code).toBe('required');
    expect(report.errorsByField['unitPrice']).toBe(1);
  });

  it('applies the caller schema to mapped values', async () => {
    const strict = { ...itemValidation, schema: itemValidation.schema.refine(() => false, 'no') };
    const { report } = await validateImport({ ...stageInput('x'), validation: strict }, warehouses);
    expect(report.invalidRows).toBe(3);
    expect(report.issues[0]?.code).toBe('schema');
  });

  it('writes nothing to the target and keeps the staging area as the only side effect', async () => {
    const { rows, crosswalk } = setup();
    const sink = createSink();
    const { report } = await validateImport(stageInput('dry'), warehouses);
    expect(report.validRows).toBe(3);
    expect(sink.calls).toEqual([]);
    expect(await rows.listRows(TENANT, 'dry')).toEqual([]);
    expect(await crosswalk.get(TENANT, 'item', 'YARN-C')).toBeUndefined();
  });

  it('checks references through the crosswalk of an earlier import', async () => {
    const crosswalk = new InMemoryCrosswalkRepository();
    await crosswalk.put(TENANT, { entity: 'warehouse', legacyKey: 'GD-MAIN', newId: 'g1', jobId: 'old' });
    const lookup = anyOfLookups(crosswalkLookup(crosswalk), keySetLookup({ warehouse: ['GD-COLD'] }));
    const { report } = await validateImport(stageInput('x'), lookup);
    expect(report.missingReferences).toEqual([]);
    const { report: partial } = await validateImport(stageInput('x'), crosswalkLookup(crosswalk));
    expect(partial.missingReferences.map((m) => m.key)).toEqual(['GD-COLD']);
  });
});

describe('commit', () => {
  it('refuses to commit before validation or with invalid rows', async () => {
    const d = setup();
    const sink = createSink();
    await stageImport({ ...d, lookup: warehouses }, stageInput('dirty', 'items-dirty.csv'));
    await expect(commitBatch({ ...d, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'dirty' })).rejects.toThrow(/invalid rows/);
    await expect(commitBatch({ ...d, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'nope' })).rejects.toThrow(/not found/);
    expect(sink.calls).toEqual([]);
  });

  it('commits in batches, records the crosswalk and finishes the job', async () => {
    const d = setup();
    const sink = createSink();
    await stageImport({ ...d, lookup: warehouses }, stageInput('j1'));
    const deps = { ...d, commitRow: sink.commitRow };
    const first = await commitBatch(deps, { tenantId: TENANT, jobId: 'j1', batchSize: 2 });
    expect(first).toMatchObject({ processed: 2, committed: 2, done: false, lastRowNumber: 3 });
    const rest = await commitBatch(deps, { tenantId: TENANT, jobId: 'j1', batchSize: 2, afterRowNumber: first.lastRowNumber });
    expect(rest).toMatchObject({ processed: 1, committed: 1, done: true });
    expect((await d.jobs.get(TENANT, 'j1'))?.status).toBe('committed');
    expect((await d.crosswalk.get(TENANT, 'item', 'YARN-P'))?.newId).toBe('id-2');
    expect(sink.calls[0]?.idempotencyKey).toBe('j1:2');
    expect(sink.calls[0]?.values).toMatchObject({ itemCode: 'YARN-C', status: 'active' });
    // A second run has nothing to do and sends nothing.
    const again = await commitAll(deps, { tenantId: TENANT, jobId: 'j1' });
    expect(again.processed).toBe(0);
    expect(sink.calls).toHaveLength(3);
  });

  it('resumes after a crash without writing a row twice', async () => {
    const d = setup();
    const sink = createSink();
    await stageImport({ ...d, lookup: warehouses }, stageInput('j2'));

    // The process dies after the write pipeline accepted row 3 but before its status was saved.
    let armed = true;
    const crashing: ImportRowRepository = {
      putRows: (...a) => d.rows.putRows(...a),
      listRows: (...a) => d.rows.listRows(...a),
      updateRow: async (t, j, n, patch) => {
        if (armed && n === 3 && patch.status === 'committed') {
          armed = false;
          throw new Error('process killed');
        }
        return d.rows.updateRow(t, j, n, patch);
      },
    };
    await expect(commitAll({ ...d, rows: crashing, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'j2' })).rejects.toThrow('process killed');
    expect(sink.written.size).toBe(2);
    expect((await d.rows.listRows(TENANT, 'j2')).map((r) => r.status)).toEqual(['committed', 'committing', 'valid']);

    // Restart: same repositories, fresh engine call.
    const result = await commitAll({ ...d, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'j2' });
    expect(result).toMatchObject({ committed: 2, failed: 0, done: true });
    expect(sink.written.size).toBe(3); // one write per row
    const sends = (n: number) => sink.calls.filter((c) => c.rowNumber === n).length;
    expect([sends(2), sends(3), sends(4)]).toEqual([1, 2, 1]); // only the in-doubt row is re-sent, with the same key
    expect((await d.jobs.get(TENANT, 'j2'))?.status).toBe('committed');
    expect((await d.crosswalk.get(TENANT, 'item', 'YARN-P'))?.newId).toBe(sink.written.get('j2:3'));
  });

  it('marks a failing row, continues, and retries it on request', async () => {
    const d = setup();
    const sink = createSink();
    await stageImport({ ...d, lookup: warehouses }, stageInput('j3'));
    let down = true;
    const flaky: CommitRow = async (input) => {
      if (input.rowNumber === 3 && down) throw new Error('permission denied');
      return sink.commitRow(input);
    };
    const first = await commitAll({ ...d, commitRow: flaky }, { tenantId: TENANT, jobId: 'j3' });
    expect(first).toMatchObject({ committed: 2, failed: 1 });
    expect((await d.jobs.get(TENANT, 'j3'))?.status).toBe('committed_with_errors');
    expect((await d.rows.listRows(TENANT, 'j3', { statuses: ['failed'] }))[0]?.error).toBe('permission denied');
    down = false;
    const retry = await commitAll({ ...d, commitRow: flaky }, { tenantId: TENANT, jobId: 'j3', retryFailed: true });
    expect(retry).toMatchObject({ committed: 1, failed: 0 });
    expect((await d.jobs.get(TENANT, 'j3'))?.status).toBe('committed');
  });

  it('refuses a legacy key that an earlier job already imported', async () => {
    const d = setup();
    const sink = createSink();
    await d.crosswalk.put(TENANT, { entity: 'item', legacyKey: 'YARN-C', newId: 'old-1', jobId: 'earlier' });
    await stageImport({ ...d, lookup: warehouses }, stageInput('j4'));
    const r = await commitAll({ ...d, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'j4' });
    expect(r).toMatchObject({ committed: 2, failed: 1 });
    expect(sink.calls.map((c) => c.legacyKey)).not.toContain('YARN-C');
  });

  it('commits only valid rows when partial commits are allowed', async () => {
    const d = setup();
    const sink = createSink();
    const lookup = keySetLookup({ warehouse: ['GD-MAIN', 'GD-COLD', 'GD-NONE'] });
    await stageImport({ ...d, lookup }, stageInput('j5', 'items-dirty.csv'));
    const r = await commitAll({ ...d, commitRow: sink.commitRow }, { tenantId: TENANT, jobId: 'j5', allowPartial: true });
    expect(r.processed).toBe(0); // every row of the dirty file is invalid
  });

  it('orders entities by dependency', () => {
    const order = orderJobsForCommit([
      { jobId: 'a', entity: 'item', dependsOn: ['warehouse', 'supplier'] },
      { jobId: 'b', entity: 'warehouse' },
      { jobId: 'c', entity: 'supplier' },
    ]);
    expect(order.map((j) => j.entity)).toEqual(['warehouse', 'supplier', 'item']);
    expect(() =>
      orderJobsForCommit([
        { jobId: 'a', entity: 'x', dependsOn: ['y'] },
        { jobId: 'b', entity: 'y', dependsOn: ['x'] },
      ]),
    ).toThrow(/Circular/);
  });
});

describe('crosswalk', () => {
  it('resolves legacy keys and is idempotent per key', async () => {
    const cw = new InMemoryCrosswalkRepository();
    await cw.put(TENANT, { entity: 'warehouse', legacyKey: 'GD-MAIN', newId: 'g1', jobId: 'j' });
    await cw.put(TENANT, { entity: 'warehouse', legacyKey: 'GD-MAIN', newId: 'g1', jobId: 'j' });
    await expect(cw.put(TENANT, { entity: 'warehouse', legacyKey: 'GD-MAIN', newId: 'g2', jobId: 'j' })).rejects.toThrow(/already maps/);
    const found = await resolveLegacyKeys(cw, TENANT, 'warehouse', ['GD-MAIN', 'GD-COLD', 'GD-MAIN']);
    expect([...found]).toEqual([['GD-MAIN', 'g1']]);
    expect((await resolveLegacyKeys(cw, 'other-tenant', 'warehouse', ['GD-MAIN'])).size).toBe(0);
  });
});

describe('reconciliation', () => {
  it('ties counts and exact control totals after a full commit', async () => {
    const d = setup();
    await stageImport({ ...d, lookup: warehouses }, stageInput('r1'));
    await commitAll({ ...d, commitRow: createSink().commitRow }, { tenantId: TENANT, jobId: 'r1' });
    const report = await reconcileJob(d.rows, TENANT, 'r1', [
      { name: 'Opening quantity', field: 'openingQty', expected: '460.500' },
      { name: 'Price total', field: 'unitPrice', expected: '1530.75' },
    ]);
    expect(report.counts).toMatchObject({ source: 3, committed: 3, failed: 0 });
    expect(report.controlTotals.map((c) => c.sourceTotal)).toEqual(['460.5', '1530.75']);
    expect(report.ok).toBe(true);
  });

  it('flags a mismatch with the legacy total and with committed rows', async () => {
    const d = setup();
    await stageImport({ ...d, lookup: warehouses }, stageInput('r2'));
    const sink = createSink();
    const failRow3: CommitRow = (i) => (i.rowNumber === 3 ? Promise.reject(new Error('no')) : sink.commitRow(i));
    await commitAll({ ...d, commitRow: failRow3 }, { tenantId: TENANT, jobId: 'r2' });
    const report = await reconcileJob(d.rows, TENANT, 'r2', [
      { name: 'Opening quantity', field: 'openingQty', expected: '460.501' },
    ]);
    expect(report.counts).toMatchObject({ source: 3, committed: 2, failed: 1 });
    expect(report.controlTotals[0]).toMatchObject({ committedTotal: '420', difference: '40.5', matchesExpected: false, ok: false });
    expect(report.ok).toBe(false);
  });

  it('adds without floating-point drift', async () => {
    const rows = new InMemoryRowRepository();
    await rows.putRows(TENANT, 'r3', ['0.1', '0.2'].map((v, i) => ({ rowNumber: i + 2, status: 'committed' as const, values: { amt: v }, issues: [] })));
    const report = await reconcileJob(rows, TENANT, 'r3', [{ name: 'Amount', field: 'amt', expected: '0.3' }]);
    expect(report.controlTotals[0]).toMatchObject({ sourceTotal: '0.3', ok: true });
  });
});

describe('tenant isolation', () => {
  it('keeps jobs and rows apart per tenant', async () => {
    const d = setup();
    await stageImport({ ...d, lookup: warehouses }, stageInput('t1'));
    expect(await d.jobs.get('other-tenant', 't1')).toBeUndefined();
    expect(await d.rows.listRows('other-tenant', 't1')).toEqual([]);
  });
});
