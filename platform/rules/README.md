# platform/rules

Versioned decision tables per tenant, on the ZEN rules engine (technical plan D18). Tables choose routes, codes and thresholds. Calculations stay in domain code; read `CONVENTIONS.md` before adding a table.

## Use

```ts
import { DecisionService } from '@loomtiq/rules';

const decisions = new DecisionService(db).forTenant(tenantId);
const { result, decisionKey, version } = await decisions.evaluate(
  'approval.routing',
  { documentType: 'purchase-order', branchCode: 'MAIN', amount: '20000.0000' },
  '2026-11-16', // as-of date, YYYY-MM-DD
);
```

`evaluate` opens a tenant-scoped transaction, loads the newest version of the key with `effective_from <= asOf`, and evaluates only that document in the sandbox (below). It throws `DecisionNotFoundError` when no version is effective yet, `RulesInputError` for a bad date, input or document, and `RulesEvaluationError` (`code: 'rules_evaluation'`) with a `reason` when the sandbox stops or fails the evaluation. Call `disposeRulesSandbox()` at shutdown.

Input guards: JavaScript numbers are rejected anywhere in the input. Fields named `amount`, `quantity`, `qty`, or ending in `Amount`, `Quantity`, `Qty` must be decimal strings. If a table rewrites one of those strings, the call fails.

## Publish and seed

```ts
await withTenantSession(db, tenantId, (tx) =>
  publishDecision(tx, {
    tenantId,
    decisionKey: 'approval.routing',
    effectiveFrom: '2027-04-01',
    content,
  }),
);
await seedTenantDecisions(db, tenantId); // sample templates, only for keys the tenant lacks
```

Publishing first runs the save-time check, then inserts the next version number. `effectiveFrom` must be later than the current version's. Nothing is updated or deleted.

The save-time check (`checkDecisionDocument`, technical plan D18) allows only input, output, decision-table and expression nodes, compiles the document, and parses every non-blank cell expression without running it, within a total time budget. It throws `RulesInputError` whose `issues` name each rule and column that does not parse. `findDecisionIssues(content)` is the same check for an editor while a user types: it returns the issues, runs at lower priority than evaluations and saves, and throws `RulesEvaluationError` with reason `busy` when its queue is full.

## Sandbox

Tenants edit their own tables, so a table must never stall or crash the API. The engine runs native code, which a JavaScript timeout cannot stop and the V8 heap limit does not cover. Every evaluation and check therefore runs in a pool of child processes (`src/sandbox`):

- each evaluation has a deadline, and each check a total time budget; a child that passes its deadline is killed;
- each child has a resident-memory limit (`memoryMb`, total RSS including native allocations and Node's own baseline of a few tens of MB), checked on every watchdog tick while a request runs; V8 gets half of it as its heap limit;
- a watchdog kills a child whose main thread stops sending heartbeats;
- a killed or crashed child is replaced on the next request;
- documents are cached in each child by SHA-256 content hash, so a large table is sent to a child once;
- children start with an empty environment, so tenant content never sees database URLs or keys.

| `reason` | Meaning |
| --- | --- |
| `timeout` | Ran past its deadline and was stopped |
| `unresponsive` | The child stopped answering and was stopped |
| `memory` | The child exceeded its memory limit |
| `crashed` | The child exited unexpectedly |
| `unavailable` | No child could start (for example, a missing script), or the pool is shut down |
| `busy` | An interactive check found its queue full |
| `engine` | The engine reported an error for this document and input |

Configure the process-wide pool once at start-up, or pass a `RulesSandbox` to `DecisionService`, `checkDecisionDocument` and `publishDecision`:

```ts
configureRulesSandbox({
  poolSize: 2,          // child processes
  memoryMb: 512,        // per child
  timeoutMs: 2000,      // per evaluation
  checkBudgetMs: 5000,  // per document check, kept well under the 30 s idle-transaction limit
  silenceMs: 2000,      // watchdog
  interactiveQueue: 8,  // interactive checks that may wait
});
```

Interactive checks use at most `poolSize - 1` children, so a save or an evaluation always finds a child.

**How the memory limit is enforced.**

- On Linux the pool reads each child's resident memory from `/proc/<pid>/status`, so the check works even while the child's main thread is stuck in native code.
- On Windows and macOS it uses the resident memory the child reports in its heartbeat. A child whose main thread is stuck stops reporting, and the silence watchdog stops it instead.
- `probe()` returns `memoryLimitBytes`, `residentBytes` and `memoryWatch` (`'process-table'` or `'heartbeat'`).
- **This is a polled limit, not a kernel limit.** A child can overshoot it for up to one 50 ms tick before it is killed.
- `ulimit -d` is not used: on Linux, V8's start-up address-space reservations count against it, so a child with any useful limit cannot start.
- The hard memory limit belongs on the container that runs the API (a cgroup memory limit), sized to cover the API and `poolSize × memoryMb`.

**Bundled hosts.** The child is a separate script: `dist/src/sandbox/child.js` after `build` (tests run `src/sandbox/child.ts` directly). A host that bundles this package, such as a webpack build of the API, must ship that file and pass its path as `childPath`.

## Templates

`src/templates/` holds two generic samples, each with a `*.cases.json` that the unit tests run:

- `approval.routing`: approver role and levels by document type, branch code and amount.
- `date.policy`: per transaction type, whether future dates and backdating are allowed and whether backdating needs approval (technical plan D12).

All thresholds are sample values, not policy.

## Database

Schema `rules`, table `rule_decision`, tenant-owned with forced row-level security. `loomtiq_app` has `SELECT` and `INSERT` only (`appendOnlyTables` in `infra/migration.json`). Unique on `(tenant_id, decision_key, version)` and on `(tenant_id, decision_key, effective_from)`.

## Tests

```bash
pnpm exec nx run platform-rules:test               # templates, guards, sandbox limits and scheduling; no database
pnpm exec nx run platform-rules:integration-test   # as-of, tenant isolation, insert-only, save check, timeout; needs PostgreSQL
```
