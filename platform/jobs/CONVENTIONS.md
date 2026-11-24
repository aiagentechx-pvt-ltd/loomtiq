# Workflow conventions

Durable workflows run on DBOS Transact inside the API process, behind `@loomtiq/jobs` (technical plan D17). There is no Redis and no message broker. Decision tables are a separate package (D18) and are not a workflow engine.

Modules import `@loomtiq/jobs` and never `@dbos-inc/*`. Lint enforces it.

## Who owns the database connection

DBOS system tables live in schema `dbos` on the API's one runtime-role pool (`loomtiq_app`). `startJobs({ pool, register, identity })` hands that pool to the Drizzle datasource and to the DBOS system database. Neither opens a pool from a URL and neither closes this one. `runMigrations` is false at launch.

`migrateJobsSchema(MIGRATION_DATABASE_URL)` creates or upgrades the `dbos` schema and grants it to `loomtiq_app`. Call it from the migration step, next to the module migrations, and never from the API process. The runtime role has no `CREATE` on the schema.

The `dbos` tables are readable by the runtime role across tenants and have no row-level security. That is why payloads are ids only (below).

## Durable tenant writes

A business write that must happen exactly once uses `tenantTransaction(name, fn)`:

```ts
const post = tenantTransaction('post-receipt', async (tx, receiptId: string) => {
  // tx is scoped: app.tenant_id, app.company_ids, app.branch_ids, app.user_id are set
  return insertReceipt(tx, receiptId);
});
// in the workflow: await post(scope, receiptId)
```

The first statement sets the tenant session (`withTenantTransaction` from `@loomtiq/db`). The write and DBOS's step-completion row commit in one database transaction, so a crash cannot leave one without the other. A plain step that opens its own scoped transaction commits the write first and records the step afterwards. A crash between the two runs the write again. Do not do that for a posting.

`scope` is a `JobScope`: `tenantId`, `userId`, and optional `branchIds` and `companyIds`. They are ids, so they may travel in a workflow input. Resolve branch and company ids with the org module's `ScopeResolver` when you start the workflow. Empty lists match no branch-owned or company-owned row. A step that skips the scope sees no tenant rows, because the role cannot bypass row-level security.

Register workflows, steps, and transactions inside the `register` callback of `startJobs`. `tenantTransaction` needs the datasource that `startJobs` installs, and registration must finish before launch.

## Workflow ids

Ids are deterministic per business key:

```ts
workflowIdFor('grn-approve', grnId); // grn-approve:<grnId>
workflowIdFor('period-close', `${companyId}:${period}`);
```

Starting a workflow with an id that already exists returns the existing run. A double click or a retried request cannot start a second one. Kinds are lowercase slugs. Keys are 1-180 characters of letters, digits and `. _ : -`.

## Payloads are ids only

Workflow inputs, outputs, events, and messages carry ids and status tokens: a tenant id, a user id, a workflow id, a business key, `approved`. Never put a name, an email address, an account number, or an amount in them. `workflowPayload` and `workflowIdValue` reject amounts (`10.50`), email addresses and anything with spaces. Read the real data inside a `tenantTransaction` step.

## Steps that leave the database

PDF, email, bank file, and statement parsing steps are idempotent:

- Build the key with `externalStepKey(workflowId, stepName)`, for example `grn-approve:<id>:send-email`.
- Check the key before acting, and pass it to the external system as its own idempotency key.
- DBOS records the step result, so a recovery after the step finished does not call it again. The key covers the case where the call succeeded and the process died before the record.

## Code versioning and recovery

The host sets `identity.applicationVersion` (such as `<product>-workflows-1`) and `identity.executorId` (such as `<product>-api`) from its configuration. A restarted API launches DBOS with the same executor id and resumes its pending workflows from the last completed step. A random executor id per boot would leave them unrecovered.

Do not edit the step sequence of a workflow that may still be running. Add a new function name (`approveGrnV2`) and keep the old one until its runs have finished. Bump the application version only when every process should stop recovering the previous generation.

## Approvals and queues

An approval is a workflow that waits for a decision message with `recv(topic, { timeoutSeconds })`, publishes its state with `setEvent`, and is answered with `send(workflowId, decision, topic)`. Use a deterministic idempotency key on `send` so a retried call does not queue a second message. Queues are created through `startJobs({ queues: { name: concurrency } })`.
