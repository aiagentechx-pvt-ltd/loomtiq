# api host

The NestJS host that wires modules together. Domain rules stay in the modules.

## System callers

Work the server starts on its own (an outbox consumer, a scheduled job) is not a user and has no request. It uses a system caller from `src/system/system-caller.ts`:

- Declare a purpose once with `systemPurpose(catalogue, { id, name, keys })`. `id` is a fixed UUID that never changes: it is the audit actor id. `keys` are internal permission keys only. A key a person can be granted, or an unknown key, throws at start-up.
- Build the caller for one tenant with `systemWriteCaller` (for `executeWrite`) or `systemContext` (for a module that wants its own deps shape, such as `WorkforceWriteDeps`). The result has corporate scope for that tenant, the actor `{ type: 'system', id, label: 'system: <name>' }`, and only the purpose's keys.
- The tenant id must come from a stored row, never from an HTTP request. Do not build a system caller in a controller.
- Every write the caller makes goes through `@loomtiq/write`, so it is permission-checked, validated and audited under the system actor.

A new purpose adds its own internal key to the owning module's `permissions`, a constant for its id next to the code that uses it, and a test that its audit rows carry the system actor.

## Employment exit consumer

`src/system/employment-exit-consumer.ts` processes unprocessed `workforce.employment_event` rows with the purpose `employment exit` (internal keys `workforce.employment-event.edit` and `access.user-exit.edit`). `EmploymentExitWorker` runs it every 15 seconds from API start and stops with the API. It starts only when `BACKGROUND_WORKERS` is not `off` (set `off` on extra replicas). `runOnce()` is the entry point for tests (see [Background workers in specs](#background-workers-in-specs)).

- Why not `platform/jobs`: it is not wired into the API, and it starts one durable workflow per business key. This is a poll over an outbox, so a timer with row locks fits and adds nothing to start-up.
- One event, one transaction: `FOR UPDATE SKIP LOCKED` claims the row, the access write, the IAM disable and the mark commit together. Two instances never take one event. An IAM failure, or an IAM call slower than `iamTimeoutMs` (default 10 seconds), rolls everything back, the event stays unprocessed, and the next pass retries. The claimed event id is known before anything else is read, so an event that fails, its employee lookup included, is skipped for the rest of the pass and does not hold up the others.
- The employee's current Workforce status decides, not the event's: an exit Workforce has undone before the consumer ran is only marked processed.
- Shutdown: the worker calls `consumer.stop()`, which ends the pass after the event in flight, waits for that event, then closes the consumer's pool. The IAM pool closes in `onApplicationShutdown`, after every `onModuleDestroy`, so it outlives the worker.
- Tenants come from IAM organisations (`listOrganizationIds`), because the product tables show nothing until a tenant is set. The list is cached for 5 minutes (`cached-tenants.ts`), so an exit for a tenant created in the last 5 minutes can take up to 5 minutes longer. A test that injects its own identity passes `employmentExit.tenants`, or gets no consumer.
- A host or spec that injects `access.identity` gets no floor, so the device, badge, PIN and floor-state routes answer `WRITE-002` unless it also passes `access.floor`.
- `identity/floor-directory.ts` answers IAM's `already-revoked` (another call revoked the device first) as the port's `stale` outcome, so the loser of two concurrent device revokes gets `WRITE-003` and writes no audit row. Only `revoked` is a win.

## Receipt pruning

`src/system/receipt-pruner.ts` deletes every tenant's expired command receipts (`pruneReceiptBatch`, one tenant transaction per batch of at most 1,000, at most `RECEIPT_PRUNE_MAX_PER_TENANT` rows per tenant per pass, with a warning that names a tenant at that limit). It keeps the receipts of `documentCommandTypes` (`@loomtiq/purchasing`). `ReceiptPruneWorker` runs it every `RECEIPT_PRUNE_INTERVAL_MINUTES` while `BACKGROUND_WORKERS` is not `off`, on its own pool; it writes no audit rows and logs counts only. The three settings live in `env.ts`; never hard-code them.

## Outbox pruning

`src/system/outbox-prune-providers.ts` deletes every tenant's outbox events that are older than `OUTBOX_RETENTION_DAYS`, with `pruneOutboxEvents` (`@loomtiq/inventory`) and the purpose `outbox pruning` (internal key `inventory.outbox-event.save`). `readNeededEventIds` (`@loomtiq/integration`) says which events a connection still needs. If it fails, that page of events and the tenant's later ones stay until the next pass. `OutboxPruner` goes through the tenants on its own pool, every `OUTBOX_PRUNE_INTERVAL_MINUTES`, while `BACKGROUND_WORKERS` is not `off`; it needs no adapter.

- A second reader of outbox events must add the ids it still needs to `neededEventIds` in `outboxTenantPruner`, beside those of `readNeededEventIds`, or they are deleted before it reads them.
- Each batch writes one audit row, so never change the actor id.

## Supplier figures

`src/system/supplier-period-providers.ts` brings every tenant's supplier figures up to date each minute, with `projectSupplierPeriods` (`@loomtiq/quality`) and the purpose `supplier figures` (internal key `quality.supplier-period.save`), while `BACKGROUND_WORKERS` is not `off`. It is there only when the edition's pack has quality standards. A tenant that fails is logged and tried again a minute later. It reads quality's own outbox, which is never pruned.

- Each batch writes one audit row, so never change the actor id.

## Session pass

`src/system/session-end-providers.ts` runs access's `SessionEndPass` every hour, and at API start, while `BACKGROUND_WORKERS` is not `off`, on its own pool. The pass ends sessions past their longest time that nobody used again, and the refresh tokens IAM did not end. Its audit rows name the system actor `system: session end`, and the person in `user_id`. It writes only session rows, which need no permission key, so it has no `systemPurpose`. `PassWorker` (`pass-worker.ts`) is the timer: use it for the next job of this kind.

## Integration dispatch

`IntegrationModule` serves the connection routes, and `src/modules/integration-ports.ts` wires its ports. `integrationDispatch` (`src/system/integration-jobs.ts`) takes in each connection's new stock events and sends what is due, with the purpose `integration dispatch` (internal key `integration.delivery-send.save`). `ConnectionPass` runs it for each connection of each tenant that has a user, one after the other, and `PassWorker` starts a pass every 15 seconds, and skips a turn while the pass before it still runs. A connection with a long queue sends for about 5 minutes and then lets the others go on. Core's `runConnection` keeps two workers off one connection, so an extra replica is safe.

- It starts only when `BACKGROUND_WORKERS` is not `off` and `INTEGRATION_FILE_ROOT` is set. Without a root no adapter is installed, which is logged once at start.
- Only this job reads goods receipts, as its own system caller (`goodsReceiptsFor`), so the routes' ports have none.
- Shutdown waits for the documents being sent. That can take up to twice a connection's time limit (60 seconds unless set), because a retry looks the document up before it sends it. A process killed before then leaves the document to the next run, which looks it up first.

## Daily stock check

`dailyStockCheck` (`src/system/integration-jobs.ts`) runs the scheduled stock check of each connection that has a stock file and no check of the last 24 hours, with the purpose `stock check` (internal key `integration.stock-check.save`). It runs every hour, where `BACKGROUND_WORKERS` is not `off`. It needs no adapter, so it also runs without `INTEGRATION_FILE_ROOT`. Each of the two workers has its own pool, which it closes after its last pass.

## Background workers in specs

A pass that reads while `database.reset()` empties the tables can deadlock with it. So a spec that empties tables starts no worker: it passes no `employmentExit.tenants`, and sets `BACKGROUND_WORKERS: 'off'` when it does not inject `access.identity`. `employmentExit.intervalMs: 0` stops only the exit timer; the session, receipt, outbox, supplier figures and stock check passes still run at start (`integration.stockCheckIntervalMs: 0` stops the last). A test that needs the consumer takes it from a second host that is never started. A test of the worker itself starts its own host and closes it before the test ends.

## Seats, sites and the access-request mark

- `AppModule` always composes the named-user seat release in front of any `onUserDeactivated` hook a caller passes, for the access module and for the exit consumer alike.
- `OrgModule` gets `sites`, a `SiteLedger` over `@loomtiq/entitlements` (`reserve` and `release`, resource `site`). Org never imports the platform package.
- `src/system/access-request-marker.ts` marks a Workforce access request fulfilled with the purpose `access request` (internal key `workforce.access-request.approve`). It is idempotent: a request already fulfilled is success, and a stale version is read again. The access module builds it through `AccessModuleOptions.accessRequestMarker` so it shares the module's own pool.

## Plan backfill command

`src/system/backfill-plan-allocations.ts` is a second webpack entry (`dist/backfill-plan-allocations.js`) behind `nx run loomtiq-api:backfill-plan-allocations -- (--tenant <uuid> | --all) [--yes]`. It uses the purpose `plan backfill` (internal key `access.allocation-backfill.edit`) and `executeWrite`, and reads the active users and branches through `listActiveUserIds` (access) and `listActiveBranchIds` (org). Tenants for `--all` are the IAM organisations (`IAM_DATABASE_URL`).

Its arguments, target line, confirmation and tenants come from `src/system/tenant-command.ts`. A new command for tenants is a `TenantCommand` in a file named after it, with an entry in `webpack.config.js` and a target in `project.json`.

## Supplier figures rebuild command

`nx run loomtiq-api:rebuild-supplier-figures -- (--tenant <uuid> | --all) [--yes]` (`src/system/rebuild-supplier-figures.ts`) deletes the supplier figures of a tenant and makes them again from every event, as the system actor `supplier figures`. Run it after a change of a figure's rule is deployed. The API may keep running: its regular pass takes the same locks in the same order. The figures are partly filled until the command ends. If it fails, run it again for the tenant it names; with `--all` it stops there, so the tenants after it need it too.

## Scoped settings

`src/settings/` wires `@loomtiq/settings`. `groups.ts` declares the groups, and each module that owns a setting adds its group there. `buildModulePorts` makes the one registry, because quality's `tenantLimits` and `tenantSampling` ports read it too (`declared-settings.ts`). `org-hierarchy.ts` is the `HierarchyPort` over `@loomtiq/org` (`unitPathAsOfTx`, `businessToday`). Keys are `master-data.settings.view` and `master-data.settings.edit`. Scope is checked in the platform package against the caller's assignment, so a route never trusts a client scope.

`standard-limits.ts` declares the limits a tenant sets for a pack standard (ADR-0026, amendment of 24 Dec 2026): one value per standard code, for the whole tenant only. The standard's scoring method names the limits and checks them, so nothing here knows a limit's name. The group is declared only when a loaded standard has limits. `standard-limits.controller.ts` serves `quality/standard-limits` with `quality.standard-limit.view` and `.edit`. The general settings routes reach the same value, and a write there also needs `quality.standard-limit.edit`. Setting the limits, or reading them for the tenant, needs an assignment to the whole tenant: a branch user with the key gets `AUTH-006`. A user with `master-data.settings.view` reads the values that reach their own branch through the general routes.

`sampling-numbers.ts` and its controller do the same for the numbers of a standard's sampling plan (`quality/sampling-numbers`, `quality.sampling-plan.view` and `.edit`). The setting holds decimal strings only, so a count is kept as text and the switch for flagged units as `1` or `0`; the routes speak the contract's typed shape. Without a plan in the pack, neither the group nor the routes exist.

`shelf-life.ts` declares what a tenant requires of a lot's life (ADR-0038 D4): warn or refuse at receipt, and the least life at dispatch, where an amount of 0 means none. `shelfLifeRulesPort` answers inventory's port and shipping's `dispatchMinimumLife` from it. Inventory's `branchToday` port is `branchTodayInTransaction` (`src/business-date.ts`), which reads in the command's own transaction: never wire `businessDateAtBranch` there, because it opens a second connection.

`quality-worklist.ts` declares how many days the median turnaround covers: 30 when the tenant sets nothing, and a whole number from 1 to 365. `turnaroundWindowPort` answers quality's `turnaroundWindowDays`. The summary asks before its own transaction opens, so the port opens one of its own as the signed-in caller.

## Production over inventory

`src/modules/production-ports.ts` wires the commands of inventory and quality that production nests.

- Only `raiseMaterialRequest` skips inventory's check of decimals (`quantitiesAlreadyChecked`): its quantities are worked out from the recipe. A person types the others, so inventory checks them.
- Only production may cancel the material request of an order. `cancelMaterialRequest` passes `ownDocumentType`; inventory's own route passes none and refuses it.
- End each nested inventory command with `.catch(rethrowWithInventoryCode)`, or its refusal reaches production's routes as a plain `WRITE-001`.

## Quality files of a pack

`src/modules/quality-pack.ts` reads `quality/standards.json`, `defects.json` and, when the pack has them, `sampling-tables.json` and `scorecard.json`. It checks each file, then the files with each other (`checkQualityPack`), then each standard's parameters. A wrong sampling plan or table stops the start, naming the file. The parameters of a standard with a table are checked with a row of the table in place, as an inspection keeps them.

## Measured values from quality to inventory

`src/modules/measured-attributes.ts` wires quality's `recordMeasuredAttributes` to `recordAttributesCommand` with reason code `quality_result`. A value goes to the handling unit when the stock key has one and its type takes the attribute, otherwise to the lot when the attribute applies to lots, otherwise nowhere. It is converted to the unit of the attribute's definition.

- `attribute-links.ts` stops the start when a characteristic's `attributeCode` names an attribute that could never take the value. Keep it in step with what inventory refuses: a refusal at the decision blocks that request for good, because a finished unit cannot be corrected.
- For the same reason a value too large for the attribute's unit is left out with a warning, not refused.
- When several handling units of one lot send a value to the lot, the lot shows the last one written, in the order of the inspection's units. Link an attribute of handling units where the units differ.
- Whoever decides also needs `inventory.attribute.save` once a standard has a link.
- Each unit is one or two nested commands, so a decision on a request with many units takes longer when its standard has a link.

## Logs and request ids

`src/observability/` holds the logging and the [traces](#traces). `main.ts` builds one `pino` logger, routes Nest's logger through it (`bufferLogs: true`) and mounts `requestLogging`, which gives each request an `X-Request-Id` and writes one `request completed` line per response.

- A client `X-Request-Id` is kept only when it matches `^[A-Za-z0-9._-]{8,128}$`; anything else is replaced by a UUID.
- Every line of a request carries `request_id`. With tracing on, it also carries `trace_id` and `span_id`. Once the access guard has verified the caller, it carries `tenant_id` and `user_id`, read from the guard's verified auth, never from a header.
- Never log a query string, a token, a password or a request body. The request line has the method, path, status and duration only.

## Traces

`src/observability/tracing.ts` sends OpenTelemetry traces when `OTEL_EXPORTER_OTLP_ENDPOINT` is set (see the [README](README.md#traces)).

- `start-tracing.ts` stays the first import of `main.ts`, and nothing it imports may load `http` or `pg`: they are patched while they are loaded.
- Never put a parameter value, the path or query string of a request, an error text, or a device's address or browser on a span.
- Leave the spans for connections of `pg` on. They are what keeps a query that waited for a connection in its own trace.
- Only calls to IAM carry the trace header. A new service of our own is added in `callsToIam`; a third party never is.

## Push provider

`src/push/` builds the push channel's provider for `@loomtiq/notify`. `FCM_SERVICE_ACCOUNT_JSON` (the JSON itself or the path of a secret file that holds it) and `FCM_PROJECT_ID` (required when the account is set) are checked by zod at start-up in `env.ts`; a bad account is reported by name and never echoes its text. `loadEnv` puts the result in `env.fcm` and drops the raw values. With no account, `createPushProvider` returns the fake sender, so local runs and CI need nothing. With one, it returns `FcmProvider`, whose `onDeadToken` hook calls `deadPushTokenRemover` (system purpose `push token removal`, internal key `access.push-device.edit`) to remove the refused token through `@loomtiq/access`. `AppModule` registers the provider under the `PUSH_PROVIDER` symbol; the task that first sends push messages exports it and injects it.

## Request scope

`src/scope/request-scope.ts` wraps the product resolver once in `scopeFor`, so one HTTP request reads each tenant, user and assignment scope once, and the next request reads again. `AppModule.configure` runs every route inside `runWithRequestScope`. `OrgModule` keeps the plain resolver (a branch created in a request must show at once), and the exit and sign-in workers keep theirs. Never cache a scope across requests.
