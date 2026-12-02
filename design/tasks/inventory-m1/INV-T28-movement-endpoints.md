# INV-T28: HTTP routes for the M1 movements, and a command client

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (`api/` and `ui/`) |
| Goal | Every M1 command is served under `/v1/inventory/movements/…` with its permission and the active branch, so a screen, the floor app or an outside floor system can post it |
| Contract | INV-T21's paths in `inventoryMovementPaths`, and the existing `putAway`, `transfer` and `adjustment` paths |
| Generator | None |
| Copy this | The `receipt` and `status-change` routes in `api/inventory.controller.ts` (INV-T17); `core/inventory/tests/route-permissions.spec.ts`; `ui/http-inventory-read-api.ts` for the client's shape |
| Depends on | INV-T27 |
| Size | Medium: about 300 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Routes.** One `POST` per command: put-away, transfer, adjustment, issue to production, return from production, general issue, ship, scrap, opening balance, production report and reversal.
   - Each route has `@RequirePermission` with the type's key from INV-T22.
   - Each runs `executeCommand(writeCaller, <factory>({ branchId, ports }), body)` and answers `200 { data }`.
   - **Copy the existing two routes exactly.** If the controller grows past about 300 lines, split the movement routes into `api/movement.controller.ts` and register both controllers in `InventoryModule`.
2. **Errors** come from the existing `write-error.filter.ts`: `insufficient_stock`, `route_not_allowed` and `reversal_not_allowed` are `422` with the field, and `idempotency_conflict` is `409`. If a new code isn't mapped, add it to the filter's table, not to a route.
3. **Client.** Add `ui/http-inventory-command-api.ts`:
   - `httpInventoryCommandApi(fetchImpl = fetch)` with one method per command;
   - each method takes the parsed command and returns the parsed result;
   - a failure throws an `Error` carrying the code and the field.

   Export it from `ui/index.ts`. No screen uses it yet; a UI task follows.
4. **No host change.** `products/loomtiq/apps/api/src/permissions.ts` already spreads inventory's permissions, and the module is registered (HOST-1). Check that the new keys appear in the catalogue, but don't edit the host.

**Files:**
- Change `api/inventory.controller.ts` (or create `api/movement.controller.ts`), `api/inventory.module.ts` if it is split, `ui/index.ts`, `README.md` (the routes table) and `AGENTS.md`.
- Create `ui/http-inventory-command-api.ts`, `tests/http-inventory-command-api.spec.ts` and `tests/integration/movement-api.integration.spec.ts`.
- Extend `tests/route-permissions.spec.ts`.

**Acceptance criteria and tests** (`INV-T28 TC<n>`)
- **TC1** (unit) Every route has a permission, each key is in `permissions`, and each movement route uses its own type's key.
- **TC2** (integration, through the controller with a fake principal, as INV-T17 TC2) A receipt, then put-away, issue to production, production report, ship, and a reversal of a manual transfer, all post into the principal's active branch and return the contract's result shapes.
- **TC3** (integration) No active branch is `AUTH-006`, and nothing is stored. `insufficient_stock` comes back as `422` with the field, and a changed replay as `409`.
- **TC4** (unit) With a fake `fetch`, each client method calls its contract path, sends the body, parses the result, and rejects a non-2xx response or a body that fails the schema.
- **TC5** (manual) The checks in README §3, plus `core-inventory-ui` lint and typecheck. With the API running, `GET /v1/access/permissions` (or whatever the catalogue route is) lists the new keys.

**Out of scope:** screens, service-account sign-in for an outside floor system (M1-Q3), events, the host app.
