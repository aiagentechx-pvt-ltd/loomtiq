# INV-T33: Simulation suite for I1, I2, I3 and I5 (part 1: the stock-keeping steps)

> **Re-planned by the planner, 3 Dec 2026.** The first attempt stopped at the 500-line limit with about 1,017 lines of test code. The estimate of 380 was wrong: `invariants.ts` and the two specs alone are about 470 lines. The task is now split **by step kind**, so each part runs the full seeded suite over its own steps:
> - **INV-T33 (this file):** the invariants, the harness, and the steps receive, opening balance, put-away, transfer, status change, adjustment and reversal.
> - **[INV-T33b](INV-T33b-simulation-issue-and-production-steps.md):** adds scrap, general issue, ship, issue to production and production report as new entries in the step table.
>
> **Continue from the uncommitted draft** in `core/inventory/tests/integration/simulation/`: trim it to this scope and reshape it per decisions 3 and 9. Don't start again.

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (tests) |
| Goal | Random, seeded sequences of real movement commands against the real database leave invariants I1, I2, I3 and I5 (design §11) true after every step, and a failing seed replays exactly |
| Contract | None new. The commands in `index.ts`; `InventoryRefusal.refusalCode` (INV-T30) |
| Generator | None |
| Copy this | `tests/integration/inventory-fixtures.ts` (`runCommand`, `seedItem`, `seedLocation`, `ports`, `callerOf`); the command bodies in `tests/integration/placement.integration.spec.ts`, `sink.integration.spec.ts`, `opening-balance.integration.spec.ts`, `production-report.integration.spec.ts` and `reversal.integration.spec.ts`; `platform/write/tests/derive-command-id.spec.ts` for fast-check (`import fc from 'fast-check'`); `platform/schema/core/test/hostile-properties.test.ts` for `fc.asyncProperty` |
| Depends on | INV-T30 merged; CO-Q5 answered |
| Size | Medium–large: about 950 lines of **test** code. **Revised again 3 Dec** from the measured draft (939 lines, already shaped as decision 9 asks), with room for fixes the first check run finds. **Stop rule: past 1,100, stop and tell the planner.** Don't compress code to meet it (R7) |

**Design decisions**
1. **fast-check** is already a root devDependency (`4.10.2`); no new dependency.
2. **One run:**
   - reset the database (fast-check's per-run `beforeEach` on the async property, calling `database.reset()` and `unitCodeOf.clear()`);
   - seed a fixed world: two items (base units with 3 and 0 decimals), one each of `receiving`, `quality`, `staging` and `production`, and two `storage` locations on branch 0;
   - run a generated list of **1 to 25 steps**.
3. **Steps** (one fast-check arbitrary each):
   - receive, opening balance, put-away, transfer, status change (to `quality_hold` and back);
   - adjustment (both directions);
   - reversal of an earlier movement.
   - Scrap, general issue, ship, issue to production and production report are **INV-T33b**, not this task.

   A step picks keys, locations and earlier movements by index into what the run has posted so far.
4. **Quantities are decimal strings, never floats** (rule 3). Build them from integer arbitraries, for example a whole part and up to 3 decimals joined as a string. Some draws must exceed the balance, so refusals happen.
5. **Allowed refusals:** an `InventoryRefusal` with `insufficient_stock`, `route_not_allowed` or `reversal_not_allowed`. Any other error fails the run. After a refusal, the movement count, line count and every balance are unchanged.
6. **Invariant checks** after **every** step, in `tests/integration/simulation/invariants.ts`:
   - read rows with the Drizzle query builder as the corporate clerk;
   - sum with `@loomtiq/decimal` in TypeScript;
   - **no raw SQL**, and no `sql` template.
7. **The invariants, exactly:**
   - **I1:** every line's from key and to key have the same item and variant; and per item and variant, the sum over all keys of (in − out) base quantity is zero.
   - **I2:** for every key on a **physical** location, the balance (stripes summed) equals (in − out) over its ledger lines. A key on a **virtual** location has no balance row.
   - **I3:** M1 stores no negative-stock policy, so every item blocks. Per key, on-hand ≥ 0, reserved ≥ 0, and reserved ≤ on-hand.
   - **I5:** for every reversal, per key, the net of the original plus the net of the reversal is zero.
8. **Refusal steps.** Each allowed code is reachable with this task's steps; make each one a step kind of its own so TC5 can't pass by luck:
   - `insufficient_stock`: a transfer of more than the key holds;
   - `route_not_allowed`: a put-away **from** a storage location (put-away only leaves receiving, quality or staging);
   - `reversal_not_allowed`: a second reversal of a movement already reversed, or a reversal of a reversal.
9. **One small function per step kind, picked from a table** (R5): `const stepRunners: Record<StepKind, StepRunner>`. No `switch` over all kinds in one function. INV-T33b adds entries to this table and nothing else in the harness. In the draft, also fix these:
   - no `!` (R14);
   - no boolean positional parameter, such as the last argument of `tryCommand` (R6);
   - no one-letter or empty names, such as `p` (R2, R3).
10. **Determinism:** fixed seeds in a constant list (CO-Q5 default: 3 seeds, `numRuns` sized so the file runs in about 90 s). Set an explicit test timeout. A failure prints the seed and path; README troubleshooting says how to rerun one seed.

**Files:**
- Create `tests/integration/simulation/simulation-steps.ts` (arbitraries and the step runner), `tests/integration/simulation/invariants.ts` and `tests/integration/simulation/invariants.integration.spec.ts`.
- Change `README.md` (glossary: simulation, seed; troubleshooting: "a simulation seed fails": rerun with that seed and path, then reduce).
- Don't change `inventory-fixtures.ts` (import from it), any `application/` or `infra/` file, or `vitest.integration.config.ts`. If the suite finds a real bug, **stop and report it with the seed**; never weaken a check (rule 10).

**Acceptance criteria and tests** (`INV-T33 TC<n>`, integration)
- **AC1** *Given* random command sequences from the fixed seeds, *when* each step completes, *then* I1 holds.
  - **TC1** I1 for every seed.
- **AC2** … *then* I2 holds.
  - **TC2** I2 for every seed, including "no balance row on a virtual key".
- **AC3** … *then* I3 holds.
  - **TC3** I3 for every seed.
- **AC4** … *then* I5 holds for every reversal posted.
  - **TC4** I5 for every seed. At least one run per seed posts a reversal: assert this, so the check is not vacuous.
- **AC5** *Given* a refused step, *when* it returns, *then* nothing changed.
  - **TC5** Counts and balances are unchanged after each refusal. Across the seeds there is at least one refusal of each allowed code.
- **AC6** *Given* a deliberately broken check, *when* the suite runs, *then* it fails.
  - **TC6** (unit, in the same folder) Each invariant function, given hand-built rows that break it, reports the key or item and the values (R16).
- **AC7** Checks.
  - **TC7** (manual) The checks in README §3; record the suite's run time in the pull request.

**Out of scope:** the issue and production steps (INV-T33b); I6 and I7 (INV-T34); concurrency; fault injection; the nightly seed job; lots, handling units and variants (M2); I4 and I8.
