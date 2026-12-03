# INV-T34: Simulation for I6 and I7, concurrent steps, and the ledger tables in the two-tenant suite

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (tests) |
| Goal | The simulation also shows that a replayed command changes nothing (I6), and that tenant A never reads or changes tenant B's stock (I7). Concurrent steps keep every invariant. `movement` and `movement_line` join the two-tenant suite, so M1's exit "the two-tenant suite passes" covers every inventory table |
| Contract | None new. `defineAppendOnlyTenantIsolation` (TST-T02); `inventoryEventNames` (INV-T29) |
| Generator | None |
| Copy this | INV-T33's `tests/integration/simulation/*`; `tests/integration/ledger.integration.spec.ts` `seedLedgerForTenant` and TC8 (tenant B rows); `tests/integration/outbox-event.integration.spec.ts` (INV-T31, the append-only subject) |
| Depends on | INV-T33 and TST-T02 merged. **Not on the outbox:** if INV-T32 has not merged when this starts, leave out every outbox part (`outbox_event` in decisions 1 and 2, decision 4, AC4/TC6); INV-T32 then adds those checks to the simulation itself |
| Size | Medium: about 450 lines of **test** code (revised 3 Dec: INV-T33 came in at about 2.5 times its estimate). **Stop rule: past 800, stop and tell the planner** (raised from 650 on 3 Dec after the reviewed draft measured 741). Don't compress code to meet it (R7) |

> **Planner notes, 3 Dec 2026, before the first run:**
> - **The outbox parts are out.** INV-T32 hasn't merged (the owner's M1-Q4 is open), so leave out `outbox_event` in decisions 1 and 2, decision 4, and AC4/TC6, as "Depends on" says.
> - **A separate suite file for I6, I7 and the pairs:** `tests/integration/simulation/replay-tenancy.integration.spec.ts`, with its own fixed seeds. Replaying every step doubles the commands, and the INV-T33 file already uses most of CO-Q5's budget of about 90 s per suite. Leave `invariants.integration.spec.ts` and its `RUNS_PER_SEED` (12) as they are. Reuse the step table and invariants by import; don't copy them.
> - **Also, from the INV-T33b review:** name the `whole >= 16` threshold in `drawnQuantity` as a constant (R8).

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
- Create `tests/integration/simulation/replay-tenancy.integration.spec.ts`. Change `tests/integration/simulation/simulation-steps.ts`, `tests/integration/simulation/invariants.ts`, `tests/integration/ledger.integration.spec.ts` and `README.md` (troubleshooting: "a concurrent simulation step deadlocks": balances were not changed in stock key order).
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

## Review follow-up, 3 Dec 2026 (planner, after the first commit)

The first commit is accepted as a base. These seven points are **one follow-up commit, tests only**: `simulation-steps.ts`, `invariants.ts`, `invariants.spec.ts` and `replay-tenancy.integration.spec.ts`.

1. **The pair can't deadlock, so AC3 proves nothing.** Both transfers leave one key for two places. They share one balance row, so no lock cycle is possible, whatever order the posting uses.
   - When another live key has the same item, variant, status and status reason in a different place (the counterpart), run the two transfers in opposite directions: key → the counterpart's place, and counterpart → the key's place. Both commands then change the same two balance rows.
   - Keep today's pair as the fallback when there is no counterpart.
   - The fixed prefix makes an opposing pair certain: two openings of one item in two storage places, then the pair.
2. **A deadlock is never reported.** `sqlStateOf` accepts five digits only. `40P01` and `55P03` each hold a letter, so `isDeadlockOrLockTimeout` is always false.
   - Move the check to a pure function in `invariants.ts`, so it has a unit test. It walks the `cause` chain to a named depth and compares `code` with the two named states.
   - The same pattern is in `tests/integration/postgres-expect.ts` and in `platform/testing`'s `postgresCode`. Leave both: they get their own task.
3. **R14, no `as`.** `runGuardedCommand`, `verifyIdempotentReplay` and `recordConcurrentSuccess` take `CommandDefinition<unknown, R>`, which forces three casts.
   - Give them a type parameter for the command's input (`runCommand` already takes `body: unknown`) and one for the body (`B extends ReplayableBody`). `isReplayableBody` and its throw then go.
   - If a cast is still needed, stop and tell the planner the line and the compiler's message.
4. **R7, don't match our own message.** `runForeignKey` throws inside its `try`, then compares `error.message` to tell its own error apart. `verifyIdempotentReplay` also throws inside its `try`. Add one small helper that runs an action and returns what it threw, or `undefined`, and branch on that.
5. **R4, `runForeignKey` chooses its attempt twice:** `useKey && foreignKeyId !== undefined` before the call and again in the `catch`, plus an `else { return; }` that can't run. Choose once, the attempt and its refusal check together.
6. **TC4 misses `movement_line`.** `tenantVisibleIds` reads the lines and nothing checks them. Read each visible line's `movementId`, and assert that none is one of B's movements.
7. **Compare the replayed result by value:** `expect(replay.data, 'I6 same-body replay returned a different result').toEqual(args.firstResult)`. `postgres-expect.ts` already uses `expect` in a helper. `JSON.stringify` fails on key order alone.

**Tests added:**
- **TC5b** (integration) Each seed runs at least one opposing pair in which both commands post, with no `40P01` or `55P03`, and the invariants hold after it.
- **TC5c** (unit, `invariants.spec.ts`) A `40P01` two causes deep is reported with both command ids and the state. So is `55P03`. A `23505` and an `InventoryRefusal` are not.

**Size:** about 110 lines added and 60 removed. **Stop past 180 added.**

**Not here:** two postings that create the same stock keys in opposite line order deadlock. That is real (reproduced on 3 Dec: 10 of 12 rounds of two concurrent two-line receipts) and is a posting change, so it is its own task, INV-T36. The opposing pair above names keys that already exist, so it doesn't reach that fault. **If an opposing pair does deadlock, stop and report it (rule 10).**

## Follow-up reviewed, 3 Dec 2026 (planner, after the follow-up commit)

**Accepted.** All seven points are done, in the four test files.

- **Checked by the planner on the follow-up commit, without the Nx cache:** `core-inventory` lint, typecheck, unit tests (78 of 78) and the whole integration target (139 of 139 in 5 m 28 s). No `40P01` in the run.
- **TC5b holds.** Each seed posts an opposing pair, so the balance lock order is now tested by two commands that change the same two rows.
- **Size:** 241 lines added and 113 removed. The stop was 180 added, and Cursor counted the net 128. Accepted, because most of the added lines replace others. The next task says plainly that its stop counts added lines.
- **Left as they are:**
  - three signatures run past 100 characters, and no check looks at formatting;
  - the report says "deadlocked" for `55P03` as well, which is a lock timeout;
  - `counterpartOf` compares item, variant, status and status reason. That is the whole key in M1. M2 adds the tracking dimensions when it seeds them ([M2 README §5a](../inventory-m2/README.md#5a-tasks-to-update-once-adr-0028-is-accepted)).
