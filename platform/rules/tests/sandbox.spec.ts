import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDecisionDocument,
  decisionTemplates,
  findDecisionIssues,
  RulesEvaluationError,
  RulesInputError,
  RulesSandbox,
  type RulesSandboxOptions,
} from '../src';
import { residentBytes } from '../src/sandbox/pool';

/** Slower machines raise this, as the other performance budgets in the workspace do. */
const SCALE = Number(process.env.LMTQ_PERF_BUDGET_SCALE ?? 1) || 1;
const FAKE_CHILD = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/fake-child.mjs');
/** About half a minute of native work with almost no memory: two nested 30 000-item loops. */
const RUNAWAY = 'some([0..30000], some([0..30000], # < 0))';

const pools: RulesSandbox[] = [];
function pool(options: RulesSandboxOptions = {}): RulesSandbox {
  const sandbox = new RulesSandbox(options);
  pools.push(sandbox);
  return sandbox;
}
afterAll(() => {
  for (const sandbox of pools) sandbox.dispose();
});

function expressionDocument(expression: string) {
  return {
    nodes: [
      { id: 'in', type: 'inputNode', name: 'Request', position: { x: 0, y: 0 } },
      {
        id: 'calc',
        type: 'expressionNode',
        name: 'calc',
        position: { x: 200, y: 0 },
        content: { expressions: [{ id: 'e1', key: 'band', value: expression }] },
      },
      { id: 'out', type: 'outputNode', name: 'Response', position: { x: 400, y: 0 } },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', targetId: 'calc' },
      { id: 'e2', sourceId: 'calc', targetId: 'out' },
    ],
  };
}

function tableDocument(rules: Record<string, string>[]) {
  return {
    nodes: [
      { id: 'in', type: 'inputNode', name: 'Request', position: { x: 0, y: 0 } },
      {
        id: 'dt',
        type: 'decisionTableNode',
        name: 'routing',
        position: { x: 200, y: 0 },
        content: {
          hitPolicy: 'first',
          passThrough: false,
          executionMode: 'single',
          inputs: [{ id: 'doc', name: 'Document type', field: 'documentType' }],
          outputs: [{ id: 'role', name: 'Approver role', field: 'approverRole' }],
          rules: rules.map((rule, index) => ({ _id: `r${index}`, ...rule })),
        },
      },
      { id: 'out', type: 'outputNode', name: 'Response', position: { x: 400, y: 0 } },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', targetId: 'dt' },
      { id: 'e2', sourceId: 'dt', targetId: 'out' },
    ],
  };
}

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RulesEvaluationError) return error.reason;
    throw error;
  }
  throw new Error('Expected a RulesEvaluationError.');
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const approval = decisionTemplates.find((template) => template.key === 'approval.routing')?.content;
const order = { documentType: 'purchase-order', branchCode: 'MAIN', amount: '20000.0000' };

describe('rules sandbox', () => {
  it('evaluates in a child process and reports its memory limit and resident memory', async () => {
    const sandbox = pool({ poolSize: 1 });
    expect(await sandbox.evaluate(approval, order)).toMatchObject({ approverRole: 'company-manager' });
    const probe = await sandbox.probe();
    expect(probe.memoryLimitBytes).toBe(512 * 1024 * 1024);
    expect(probe.memoryWatch).toBe(process.platform === 'linux' ? 'process-table' : 'heartbeat');
    if (process.platform === 'linux') {
      // Read from /proc, so a live child always shows its resident memory.
      expect(probe.residentBytes).toBeGreaterThan(0);
    }
    expect(probe.residentBytes).toBeLessThan(probe.memoryLimitBytes);
    expect(sandbox.idlePids).not.toContain(process.pid);
  });

  it('stops a runaway table at the timeout and answers the next request', async () => {
    const sandbox = pool({ poolSize: 1 });
    expect(await sandbox.evaluate(expressionDocument('1 + 1'), {})).toEqual({ band: 2 });
    const [before] = sandbox.idlePids;
    let ticks = 0;
    const ticker = setInterval(() => (ticks += 1), 20);
    const started = Date.now();
    expect(await reasonOf(sandbox.evaluate(expressionDocument(RUNAWAY), {}, { timeoutMs: 500 }))).toBe('timeout');
    clearInterval(ticker);
    expect(Date.now() - started).toBeLessThan(3000 * SCALE);
    // This process kept running while the table looped in the child.
    expect(ticks).toBeGreaterThan(5);
    await vi.waitFor(() => expect(alive(before as number)).toBe(false), { timeout: 3000 * SCALE });
    expect(await sandbox.evaluate(expressionDocument('upper(name)'), { name: 'demo textiles' })).toEqual({
      band: 'DEMO TEXTILES',
    });
    expect(sandbox.stats()).toMatchObject({ started: 2, stopped: 1 });
  }, 20_000);

  it('replaces a child that crashed during an evaluation', async () => {
    const sandbox = pool({ poolSize: 1 });
    await sandbox.evaluate(expressionDocument('1'), {});
    const [pid] = sandbox.idlePids;
    const running = reasonOf(sandbox.evaluate(expressionDocument(RUNAWAY), {}, { timeoutMs: 15_000 }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    process.kill(pid as number);
    expect(await running).toBe('crashed');
    expect(await sandbox.evaluate(expressionDocument('2 * 3'), {})).toEqual({ band: 6 });
    expect(sandbox.idlePids).not.toContain(pid);
  }, 20_000);

  it('sends a document to a child once and evaluates it from the cache after that', async () => {
    const sandbox = pool({ poolSize: 1 });
    for (const documentType of ['purchase-order', 'sales-order', 'journal-voucher']) {
      await sandbox.evaluate(approval, { ...order, documentType });
    }
    expect(sandbox.stats()).toMatchObject({ documentsSent: 1, requests: 3, started: 1 });
    // A copy with the same content has the same hash.
    await sandbox.evaluate(structuredClone(approval), order);
    expect(sandbox.stats().documentsSent).toBe(1);
    await sandbox.evaluate(expressionDocument('1'), {});
    await sandbox.evaluate(approval, order);
    expect(sandbox.stats()).toMatchObject({ documentsSent: 2, requests: 6 });
  });

  it('turns an engine error into a RulesEvaluationError with reason engine', async () => {
    const sandbox = pool({ poolSize: 1 });
    expect(await reasonOf(sandbox.evaluate(expressionDocument('1 +'), {}))).toBe('engine');
    expect(await sandbox.evaluate(expressionDocument('3'), {})).toEqual({ band: 3 });
  });
});

describe('save-time check', () => {
  it('passes valid tables and skips blank conditions', async () => {
    const sandbox = pool({ poolSize: 1 });
    expect(await sandbox.check(tableDocument([{ doc: "'purchase-order', 'sales-order'", role: '"manager"' }, { doc: '', role: '"review"' }]))).toEqual([]);
    await expect(checkDecisionDocument(expressionDocument(RUNAWAY), { sandbox })).resolves.toBeUndefined();
  });

  it('names every cell that does not parse, without running it', async () => {
    const sandbox = pool({ poolSize: 1 });
    const issues = await sandbox.check(
      tableDocument([
        { doc: '> 5 and', role: '"manager"' },
        { doc: "'purchase-order'", role: '1) or (2' },
      ]),
    );
    expect(issues).toEqual([
      'node "routing", rule 1, column "Document type": "> 5 and" does not parse.',
      'node "routing", rule 2, column "Approver role": "1) or (2" does not parse.',
    ]);
    const error = await checkDecisionDocument(expressionDocument('upper('), { sandbox }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RulesInputError);
    expect((error as RulesInputError).issues).toEqual(['node "calc", expression "band": "upper(" does not parse.']);
  });

  it('keeps the node-type rule', async () => {
    const sandbox = pool({ poolSize: 1 });
    const withFunction = { nodes: [{ id: 'f', type: 'functionNode', content: 'export const handler = () => ({})' }] };
    await expect(checkDecisionDocument(withFunction, { sandbox })).rejects.toThrow(/not allowed/);
    expect(await findDecisionIssues(withFunction, { sandbox })).toEqual([expect.stringMatching(/not allowed/)]);
  });

  it('reports a table it could not check within the total budget', async () => {
    const sandbox = pool({ poolSize: 1, checkBudgetMs: 1 });
    const rules = Array.from({ length: 2000 }, (_, index) => ({ doc: `'type-${index}'`, role: `"role-${index}"` }));
    expect(await sandbox.check(tableDocument(rules))).toEqual([expect.stringMatching(/ran out of its 1 ms budget/)]);
  }, 20_000);
});

describe('watchdog and scheduling (stand-in child)', () => {
  it('stops a child whose main thread stops answering and replaces it', async () => {
    const sandbox = pool({ poolSize: 1, childPath: FAKE_CHILD, silenceMs: 300 });
    const started = Date.now();
    expect(await reasonOf(sandbox.evaluate({}, { block: true }, { timeoutMs: 30_000 }))).toBe('unresponsive');
    expect(Date.now() - started).toBeLessThan(3000 * SCALE);
    expect(await sandbox.evaluate({}, { delayMs: 1 })).toEqual({ echo: { delayMs: 1 } });
  }, 20_000);

  it('stops a child whose resident memory goes over the limit and replaces it', async () => {
    const sandbox = pool({ poolSize: 1, childPath: FAKE_CHILD, memoryMb: 128 });
    expect(await reasonOf(sandbox.evaluate({}, { grow: true }, { timeoutMs: 30_000 }))).toBe('memory');
    expect(await sandbox.evaluate({}, { delayMs: 1 })).toEqual({ echo: { delayMs: 1 } });
    expect(sandbox.stats()).toMatchObject({ started: 2, stopped: 1 });
  }, 40_000);

  it('reports a crash and starts a fresh child', async () => {
    const sandbox = pool({ poolSize: 1, childPath: FAKE_CHILD });
    expect(await reasonOf(sandbox.evaluate({}, { exit: true }))).toBe('crashed');
    expect(await sandbox.evaluate({}, {})).toEqual({ echo: {} });
    expect(sandbox.stats()).toMatchObject({ started: 2, stopped: 1 });
  });

  it('fails clearly when the child script is missing or the pool is shut down', async () => {
    const missing = pool({ childPath: join(dirname(FAKE_CHILD), 'no-such-child.mjs') });
    expect(await reasonOf(missing.evaluate({}, {}))).toBe('unavailable');
    const stopped = pool({ childPath: FAKE_CHILD });
    stopped.dispose();
    expect(await reasonOf(stopped.evaluate({}, {}))).toBe('unavailable');
  });

  it('with one child, an evaluation and a save-time check go before queued interactive checks', async () => {
    const sandbox = pool({ poolSize: 1, childPath: FAKE_CHILD });
    await sandbox.check({ delayMs: 0 });
    const done: string[] = [];
    const interactive = [1, 2, 3].map((n) =>
      sandbox.check({ delayMs: 150, n }, { priority: 'interactive' }).then(() => done.push(`interactive${n}`)),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    const save = sandbox.check({ delayMs: 10 }).then(() => done.push('save'));
    const evaluation = sandbox.evaluate({}, { delayMs: 10 }).then(() => done.push('evaluate'));
    await Promise.all([...interactive, save, evaluation]);
    // Only the interactive check already running finishes first.
    expect(done).toEqual(['interactive1', 'save', 'evaluate', 'interactive2', 'interactive3']);
  }, 20_000);

  it('bounds interactive checks and keeps a child free for saves', async () => {
    const sandbox = pool({ poolSize: 2, childPath: FAKE_CHILD, interactiveQueue: 2 });
    await Promise.all([sandbox.check({ delayMs: 0 }), sandbox.check({ delayMs: 0 })]);
    const flood = Array.from({ length: 10 }, () =>
      sandbox.check({ delayMs: 400 }, { priority: 'interactive' }).then(
        () => 'checked',
        (error: unknown) => (error instanceof RulesEvaluationError ? error.reason : 'other'),
      ),
    );
    // One running (a pool of two leaves one child for saves and evaluations) and two waiting.
    expect(sandbox.interactiveLoad).toEqual({ running: 1, queued: 2 });
    const savedFirst = await Promise.race([
      sandbox.check({ delayMs: 10 }).then(() => 'save'),
      flood[0]?.then(() => 'interactive'),
    ]);
    expect(savedFirst).toBe('save');
    const results = await Promise.all(flood);
    expect(results.filter((result) => result === 'checked')).toHaveLength(3);
    expect(results.filter((result) => result === 'busy')).toHaveLength(7);
    expect(sandbox.interactiveLoad).toEqual({ running: 0, queued: 0 });
  }, 20_000);
});

describe('resident memory from the Linux process table', () => {
  it('reads VmRSS in bytes and ignores a status without it', () => {
    const status = ['Name:\tnode', 'VmPeak:\t 1265232 kB', 'VmRSS:\t   48212 kB', 'Threads:\t11'].join('\n');
    expect(residentBytes(status)).toBe(48212 * 1024);
    expect(residentBytes('Name:\tnode\nState:\tZ (zombie)')).toBeUndefined();
  });
});
