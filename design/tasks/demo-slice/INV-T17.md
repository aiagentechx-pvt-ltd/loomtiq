# INV-T17: Inventory HTTP: controller, `InventoryModule.register`, and the screens' HTTP client

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (the `api/` and `ui/` layers) |
| Goal | The two receipt and status commands, the location and policy commands, and the five reads are served under `/v1/inventory`, with permissions and the active branch. The inventory screens get an HTTP client |
| Contract | Merged paths: `inventoryMovementPaths.receipt` and `.statusChange`, `inventoryCommandPaths`, `inventoryReadPaths`. The branch comes from the principal's `activeBranchId`, never the body |
| Generator | None |
| Copy this | `core/finance-core/api/finance-core.module.ts`, `deps.ts`, `tokens.ts`, `request.ts`, `write-error.filter.ts` and the controller's `reader`/`writer` helpers; `core/finance-core/tests/route-permissions.spec.ts` (every route has a permission); `core/org/ui/http-branch-api.ts` (a client that parses with zod and reads a failure) |
| Depends on | INV-T16 merged |
| Size | Medium: about 470 lines of source. **Stop rule: if it passes 560, stop and tell the planner.** If jscpd flags a copied helper (the error filter or `request.ts`), stop and tell the planner |

**Design decisions**
1. **`InventoryModule.register({ databaseUrl, catalogue, resolver, ports, db?, pool? })`**, with `ports: InventoryPorts & InventoryReadPorts` (INV-T14, T16). Copy `FinanceCoreModule.register` (pool ownership, the filter, shutdown).
2. **Routes** (the controller path stays `inventory`; the global `v1` prefix is added by the host):
   - `POST movements/receipt` (key `inventory.receipt.save`), `POST movements/status-change` (`inventory.status-change.save`), `POST locations` (`inventory.location.save`), `POST tracking-policy` (`inventory.tracking-policy.save`). Each runs `executeCommand(writeCaller, <factory>({ branchId, ports }), body)` and answers `200` with `{ data }`.
   - `GET stock-state-labels`, `stock-summary`, `stock`, `stock/:stockKeyId` (`inventory.stock.view`), `ledger` (`inventory.ledger.view`), `locations` (`inventory.stock.view`). `stock/:stockKeyId` unknown gives `404`.
3. **Branch.** `request.accessPrincipal.activeBranchId` null refuses with the existing error for a branch the user cannot work in (`AUTH-006`; check `AuthErrorCode`). The `WriteCaller` is built like finance-core's `writer(request, deps)`.
4. **Replace the stub.** Delete the status stub in `api/inventory.controller.ts` (`GET inventory` returning the module name) and its module file's static form; keep `InventoryModule` exported.
5. **HTTP client**, `ui/http-inventory-read-api.ts`: `httpInventoryReadApi(fetchImpl = fetch): InventoryReadApi` (the five reads in `ui/inventory-read-api.ts`, using `inventoryReadPaths` constants and the zod schemas of the contract) and `listLocations(fetchImpl)`. A failed read throws an `Error` with a plain message. Export both from `ui/index.ts`.
6. **Commands' client is not needed** (the screens only read; receipts come from purchasing).

**Files:** Create `api/deps.ts`, `api/tokens.ts`, `api/request.ts`, `api/write-error.filter.ts`, `ui/http-inventory-read-api.ts`, `tests/route-permissions.spec.ts`, `tests/integration/inventory-api.integration.spec.ts`, `tests/http-inventory-read-api.spec.ts`. Change `api/inventory.controller.ts`, `api/inventory.module.ts`, `api/index.ts`, `ui/index.ts`, `index.ts`, `README.md` (the routes table), `AGENTS.md`. Don't touch the host app, other modules or the schema.

**Acceptance criteria and tests** (`INV-T17 TC<n>`)
- **AC1** *Given* the routes, *when* the metadata is read, *then* each has a permission.
  - **TC1** (unit) Every route has `@RequirePermission`; each key is in `permissions`; the read routes use `report`-group keys; the command routes use the movement type keys.
- **AC2** *Given* a call to a command route, *when* it runs, *then* it uses the active branch.
  - **TC2** (integration) Call the controller class with a fake principal (copy the pattern the finance-core integration tests use): a receipt posts into the principal's active branch; a body that names another branch is ignored (the contract has no field for it).
  - **TC3** (integration) A principal with no active branch is refused with `AUTH-006` and nothing is stored.
  - **TC4** (integration) A command call replayed with the same body returns the same result; a changed body is `idempotency_conflict` (409).
- **AC3** *Given* the read routes, *when* they are called, *then* the contract shapes come back.
  - **TC5** (integration) `GET stock`, `stock-summary`, `ledger`, `locations` and `stock-state-labels` after a receipt and a release return objects that pass the contract schemas; `stock/<unknown id>` is 404; a bad query (`ledger` with neither key nor item) is `WRITE-001` with its field.
- **AC4** *Given* the client, *when* it calls, *then* it uses the contract paths and parses the replies.
  - **TC6** (unit) With a fake `fetch`, each method calls the right path (with `stockKeyId` and queries encoded), returns parsed data, and a non-2xx or a body that fails the schema rejects.
- **AC5** Checks.
  - **TC7** (manual) The same commands as INV-T14 TC14 for `core-inventory`, plus `pnpm exec nx run core-inventory-ui:lint` and `:typecheck` (check its target names) and the word check on `core/inventory/ui`.

**Do (in order):** 1. Confirm INV-T16 is merged. 2. Failing TC1, TC6, then TC2 to TC5. 3. Deps, filter, controller, module, client. 4. TC7, README, AGENTS.

**Out of scope:** Registering the module (HOST-1). Movement routes for put-away, transfer and adjustment. Reserve endpoints. Pagination by offset.
