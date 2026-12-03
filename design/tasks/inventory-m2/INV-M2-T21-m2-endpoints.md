# INV-M2-T21: HTTP routes and client for M2

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (`api/`, `ui/`) |
| Goal | Every M2 command and query is served under `/v1/inventory/…` with its permission and the active branch, so screens and the floor app can use them |
| Contract | INV-M2-T02, INV-M2-T03 and INV-M2-T04 paths |
| Generator | None |
| Copy this | `api/movement.controller.ts` and `api/inventory.controller.ts` (INV-T28); `ui/http-inventory-command-api.ts` and `ui/http-inventory-read-api.ts`; `tests/route-permissions.spec.ts` |
| Depends on | INV-M2-T12, INV-M2-T14, INV-M2-T16, INV-M2-T18, INV-M2-T19, INV-M2-T20 (and INV-M2-T17 if in M2) |
| Size | Medium: about 350 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Commands (POST):**
   - tracking dimensions, attributes and nesting, in `inventory.controller.ts`;
   - pack, unpack and the four handling-unit moves, in `movement.controller.ts`, each with its type's permission.
2. **Queries (GET):**
   - handling unit, trace and scan, with `inventory.stock.view`. Trace uses `inventory.ledger.view`.
3. **Errors.** Add the new codes to `write-error.filter.ts`'s 422 table: `handling_unit_move_required`, `handling_unit_too_large`, `handling_unit_not_here`, `nesting_not_allowed`, `tracking_change_strands_stock`, `lot_required`, `expiry_required`, `attribute_not_defined`, `attribute_value_invalid`, `attribute_required`, `serial_required`.
4. The client gains one method per new command and query.
5. The README routes table lists every new route.

**Files:** change `api/movement.controller.ts`, `api/inventory.controller.ts`, `api/write-error.filter.ts`, `ui/http-inventory-command-api.ts`, `ui/http-inventory-read-api.ts`, `ui/index.ts`, their specs, `tests/route-permissions.spec.ts`, `tests/integration/movement-api.integration.spec.ts`, `README.md` and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T21 TC<n>`)
- **AC1** *Given* every route, *then* each has a permission from `permissions`, and each movement route uses its own type's key.
  - **TC1** (unit) As stated.
- **AC2** *Given* a principal with an active branch, *when* a receipt with a roll unit, a put-away of the unit, a pack, a trace and a scan are called through the controllers, *then* each returns its contract shape.
  - **TC2** (integration) As INV-T28 TC2.
- **AC3** *Given* `handling_unit_move_required`, *then* HTTP 422 with the field.
  - **TC3** (integration) As stated.
- **AC4** *Given* a fake `fetch`, *then* each client method calls its path and parses the result.
  - **TC4** (unit) As stated.
- **AC5** Checks
  - **TC5** (manual) As INV-T28 TC5.

**Out of scope:** screens; the floor app; the host app.
