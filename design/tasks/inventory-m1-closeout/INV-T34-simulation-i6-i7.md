# INV-T34: Simulation for I6 and I7, concurrent steps, and the ledger tables in the two-tenant suite

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (tests) |
| Goal | The simulation also shows that a replayed command changes nothing (I6), and that tenant A never reads or changes tenant B's stock (I7). Concurrent steps keep every invariant. `movement` and `movement_line` join the two-tenant suite, so M1's exit "the two-tenant suite passes" covers every inventory table |
| Contract | None new. `defineAppendOnlyTenantIsolation` (TST-T02); `inventoryEventNames` (INV-T29) |
| Generator | None |
| Copy this | INV-T33's `tests/integration/simulation/*`; `tests/integration/ledger.integration.spec.ts` `seedLedgerForTenant` and TC8 (tenant B rows); `tests/integration/outbox-event.integration.spec.ts` (INV-T31, the append-only subject) |
| Depends on | INV-T33 and TST-T02 merged. **Not on the outbox:** if INV-T32 has not merged when this starts, leave out every outbox part (`outbox_event` in decisions 1 and 2, decision 4, AC4/TC6); INV-T32 then adds those checks to the simulation itself |

**Design decisions**
1. **I6, after every successful step:**
   - rerun the same command with the same `commandId` and body: same result, and no change to counts, balances or outbox rows;
   - rerun it with a changed body: `idempotency_conflict`, and no change.
2. **I7:**
   - before the steps, tenant B's clerk posts a receipt and a transfer;
   - a new step kind has tenant A name one of B's stock key ids or movement ids. It must be refused as not found and change nothing in either tenant;
   - after the run, tenant A's reads of `movement`, `movement_line`, `stock_key`, `balance` and `outbox_event` hold none of B's ids, and B's balances read exactly as before.
3. **Concurrent pairs:**
   - a step kind runs two commands at once (`Promise.all`) on overlapping keys;
   - both may succeed, or one may be `insufficient_stock`;
   - a deadlock (`40P01`) or lock timeout fails the run, and invariants are checked after the pair;
   - **if a deadlock appears, stop and report the seed: it is a posting bug, not a test to loosen (rule 10).**
4. **Event check** (an extra check, not a design invariant): after every step, each movement has exactly one `stock_moved` row.
5. **The two-tenant suite:** register `inventory.movement` and `inventory.movement_line` with `defineAppendOnlyTenantIsolation` in `ledger.integration.spec.ts`. Keep the existing TC8 and TC9.

**Files:**
- Don't touch `application/`, `infra/` or `inventory-fixtures.ts`.

**Acceptance criteria and tests** (`INV-T34 TC<n>`, integration)
- **AC1** *Given* any successful step, *when* it is replayed with the same `commandId` and body, *then* state is unchanged (I6).
  - **TC1** For every seed, every successful step's replay returns the same result, with identical counts, balances and outbox rows.
  - **TC2** For every seed, a changed body is `idempotency_conflict` and changes nothing.
- **AC2** *Given* two tenants, *when* tenant A runs a sequence, *then* B's rows are invisible and unchanged (I7).
  - **TC3** A's commands naming B's keys or movements are refused as not found, and nothing changes.
  - **TC4** A's reads of the five tables hold none of B's ids, and B's balances are unchanged.
- **AC3** *Given* concurrent pairs, *when* they run, *then* there's no deadlock and I1, I2, I3 and I5 still hold.
  - **TC5** For every seed with at least one pair: no `40P01` or lock timeout, and the invariants hold after each pair.
- **AC4** *Given* any posted movement in the simulation, *when* it commits, *then* exactly one `stock_moved` event exists for it.
  - **TC6** For every seed.
- **AC5** *Given* the ledger tables, *when* the two-tenant suite runs, *then* it passes.
  - **TC7** `defineAppendOnlyTenantIsolation` for `inventory.movement` and for `inventory.movement_line` (ownership `branch`).
- **AC6** Checks.
  - **TC8** (manual) The checks in README §3; record the run time. Then `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`; every inventory table now appears in a two-tenant registration.

**Out of scope:** fault injection (dropped connection, clock skew, offline device replay); the nightly seed job; reservations (I4); conversions (I8); any change to posting code.
