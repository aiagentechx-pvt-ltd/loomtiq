# platform/jobs

Durable workflows on DBOS Transact, inside the API process, on the shared runtime-role pool (technical plan D17). Modules import `@loomtiq/jobs` and never the DBOS packages. Read `CONVENTIONS.md` before writing a workflow.

## What it gives you

| Export                                                                                                                                                    | Use                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `migrateJobsSchema(migrationUrl)`                                                                                                                         | Migration step: creates the `dbos` schema and grants it to `loomtiq_app`         |
| `startJobs({ pool, register, identity, queues })`, `stopJobs()`                                                                                           | API boot and shutdown. `register` registers workflows before launch              |
| `tenantTransaction(name, fn)`                                                                                                                             | Step whose write and DBOS checkpoint commit together, tenant scope applied first |
| `workflowIdFor(kind, key)`, `externalStepKey(id, step)`                                                                                                   | Deterministic workflow ids and idempotency keys                                  |
| `workflowPayload`, `workflowIdValue`                                                                                                                      | Guard: ids only in workflow inputs, outputs, events, messages                    |
| `registerWorkflow`, `registerStep`, `startWorkflow`, `send`, `recv`, `setEvent`, `getEvent`, `retrieveWorkflow`, `getWorkflowStatus`, `currentWorkflowId` | The workflow library, re-exported                                                |
| `JOBS_SCHEMA`                                                                                                                                             | The schema of the system tables: `dbos`                                          |

## Wiring

Migration step, with the migration connection:

```ts
await migrate({ migrationUrl, appUrl, modules, check: false });
await migrateJobsSchema(migrationUrl);
```

API boot, with the pool from `@loomtiq/db`:

```ts
await startJobs({ pool, register: () => registerGrnWorkflows(), identity });
// on shutdown
await stopJobs();
```

`startJobs` launches DBOS, which resumes the pending workflows of the executor named by `identity.executorId`. The host passes `identity` (`applicationName`, `applicationVersion`, `executorId`) from its own configuration. A missing or blank value fails at start-up with an error naming it. `stopJobs` does not close the pool.

## Example

```ts
const post = tenantTransaction('post-receipt', (tx, receiptId: string) =>
  insertReceipt(tx, receiptId),
);

const approve = registerWorkflow(
  async (scope: JobScope, receiptId: string) => {
    await post(scope, receiptId);
    return (await recv<string>('decision', { timeoutSeconds: 3600 })) ?? 'timed-out';
  },
  { name: 'approveReceipt' },
);

await startWorkflow(approve, { workflowID: workflowIdFor('receipt-approve', receiptId) })(
  scope,
  receiptId,
);
```

## Lint

Modules must not import the workflow library. Add this to the module boundary rules of `eslint.config.mjs`:

```js
{
  files: ['products/**/*.{ts,tsx}', 'platform/!(jobs)/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ group: ['@dbos-inc/*'], message: 'Use @loomtiq/jobs.' }] }],
  },
}
```

## Tests

```bash
pnpm exec nx run platform-jobs:test               # ids and payload guard, no database
pnpm exec nx run platform-jobs:integration-test   # needs PostgreSQL
```

The integration test runs a real workflow against PostgreSQL: one write for two starts with the same id, tenant isolation inside a step, no DDL for the runtime role in `dbos`, and recovery of a workflow interrupted by a restart.
