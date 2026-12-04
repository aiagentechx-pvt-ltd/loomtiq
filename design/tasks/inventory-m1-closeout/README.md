# Inventory M1 close-out: outbox events, invariants in simulation, review fixes

Written by Claude Code (planner), 3 Dec 2026. [Inventory design §14](../../inventory-design.md#14-delivery-milestones) sets M1's exit as "outbox events" and "I1–I3 and I5–I7 pass in simulation; the two-tenant suite passes". The movements are done (INV-T21 to INV-T28, [inventory-m1](../inventory-m1/README.md)).

**Status:** draft for the tech lead. INV-T29 is a contract and needs the owner's approval, as INV-T21 did. The owner accepted M1-Q4's default on 2 Dec ("outbox events are not in these tasks; they're added when the first listener is planned"). §14 makes them an M1 exit criterion, so **INV-T29, INV-T31 and INV-T32 wait for the owner** to either keep that deferral (M1 then closes without them, and §14 is amended) or bring them in. The other five tasks don't depend on that answer: WRT-T05, TST-T02, INV-T30, INV-T33, and INV-T34 without its outbox-table part.

**Decided on 3 Dec 2026 by the product owner: build them now.** Every connector model in the [inventory product scope §3](../../inventory-product-scope.md#3-operating-models) needs an event for each stock change, so M1 closes with INV-T29, INV-T31 and INV-T32, and §14 stays as written. CO-Q1, CO-Q2, CO-Q3 and CO-Q6 take their defaults. INV-T29 is a contract: it still needs the CTO office's approval before it is queued. After INV-T32, a small task adds the outbox checks that INV-T34 left out.

## 1. Where M1 stands

| Exit criterion | Today | Task |
| --- | --- | --- |
| Outbox events | No outbox anywhere in `core/inventory`. `platform/connect` (design §7) is "designed, not built". The only built outbox in the repository is `workforce.employment_event` | INV-T29, INV-T31, INV-T32 |
| I1, I2, I3, I5 in simulation | Single-case integration tests only; no simulation | INV-T33 |
| I6, I7 in simulation | Replay and branch tests per command; no simulation | INV-T34 |
| The two-tenant suite | Every table except `movement` and `movement_line` is registered. The suite can't take append-only tables | TST-T02, INV-T31, INV-T34 |
| Review fixes | Refusals matched by message text; reversal parses error messages | WRT-T05, INV-T30 |
| Defects in shipped M1 code | The ledger hard-codes `reversalOf: null` and drops a source document with no id; reversal labels the base quantity with the entered unit; a receipt with another item's variant may reach a foreign key instead of a field refusal | INV-T35a, INV-T35 |
| A defect found by the INV-T34 review | Two postings that create the same new stock keys in a different line order deadlock, and one fails with `40P01` (reproduced on 3 Dec) | INV-T36 |
| A fault in test code, found by the same review | The test kit's `postgresCode` accepts a five-digit code only, so `40P01` reads as no code. The kit doesn't export it, and nine modules' tests carry their own reader (six found by the review, three more by a wider search) | TST-T03, TST-T04 |

## 2. The tasks

| Task | What | Module | Size | Depends on |
| --- | --- | --- | --- | --- |
| [INV-T29](INV-T29-event-contracts.md) | Event contracts: `inventory.stock_moved.v1`, `inventory.status_changed.v1` | `core/contracts` | S | Owner approves; CO-Q3 |
| [WRT-T05](WRT-T05-unique-violation-on.md) | `isUniqueViolationOn(error, constraint)` | `platform/write` | S | — |
| [TST-T02](TST-T02-append-only-isolation.md) | Two-tenant suite for append-only tables | `platform/testing` | S | CO-Q4 |
| [INV-T30](INV-T30-refusal-codes.md) | Refusals carry their code; the filter maps by code; reversal uses WRT-T05 | `core/inventory` (application, api) | S | WRT-T05 |
| [INV-T31](INV-T31-outbox-table.md) | `inventory.outbox_event` table, forced RLS, append-only | `core/inventory` (infra, schema) | S–M | INV-T29, TST-T02, CO-Q1, CO-Q2 |
| [INV-T32](INV-T32-write-events.md) | Write the events in the posting transaction | `core/inventory` (application, infra, api) | M | INV-T29, INV-T30, INV-T31, INV-T35; owner brings events in |
| [INV-T33](INV-T33-simulation-i1-i5.md) | Simulation suite: I1, I2, I3, I5; part 1, the stock-keeping steps (split 3 Dec) | `core/inventory` (tests only) | M | INV-T30, CO-Q5 |
| [INV-T33b](INV-T33b-simulation-issue-and-production-steps.md) | Simulation suite, part 2: the issue and production steps | `core/inventory` (tests only) | S | INV-T33 |
| [INV-T34](INV-T34-simulation-i6-i7.md) | Simulation: I6, I7, concurrent pairs; ledger tables in the two-tenant suite | `core/inventory` (tests only) | M | INV-T33, TST-T02 (outbox checks only if INV-T32 merged) |
| [INV-T35a](INV-T35a-ledger-source-document-contract.md) | Contract: a ledger row's source document may have no id | `core/contracts` | XS | Owner approves |
| [INV-T35](INV-T35-ledger-read-and-reversal-fixes.md) | Ledger shows reversals and code-only documents; reversal's base unit; variant of another item refused | `core/inventory` | S | INV-T30, INV-T35a |
| [INV-T36](INV-T36-key-creation-order.md) | A posting creates its stock keys in one fixed order, so two postings can't deadlock | `core/inventory` | M | INV-T34 and its follow-up |
| [TST-T03](TST-T03-sqlstate-letters.md) | The test kit reads a SQLSTATE that has a letter, and exports `postgresCode` and a new `expectPostgres` | `platform/testing` | S | — |
| [TST-T04](TST-T04-modules-use-kit-sqlstate.md) | Each module's tests read a database error code through the kit and drop their own reader, one module per commit: `core/inventory`, `core/purchasing`, `core/master-data`, `core/quality`, `core/org`, `platform/write`, `platform/entitlements`, `platform/periods`. `platform/tenancy` keeps its copy and gets the corrected pattern (CTO-office review) | Each module's tests | XS each | TST-T03 |

**Order.** Nothing here needs the outbox decision except INV-T29, INV-T31 and INV-T32.

- **Start now, no answers needed:** WRT-T05 (platform), TST-T02 (platform, default CO-Q4), INV-T35a (contracts, owner approval). These are three modules, so they can run in parallel.
- **Then, one implementer on `core/inventory`:** INV-T30 → INV-T35 → INV-T33 → INV-T33b → INV-T34 → INV-T36.
- **Any time, beside the inventory work:** TST-T03 (`platform/testing`). TST-T04 follows it and is not an M1 exit criterion.
- **If the owner brings events in:** INV-T29 (contracts) any time; then INV-T31 → INV-T32 on `core/inventory`, after INV-T35 and INV-T36 (INV-T32 and INV-T36 change the same two application files). Every `core/inventory` task changes the module README and `AGENTS.md`; when you rebase, keep both additions.
- **Migration numbers:** INV-T31's file expects `0013` to `0015`. They are whatever `db:generate` gives at the time; if M2 schema tasks merged first, the numbers move. Never rename to force a number.

## 3. Rules for every task

**Read first:** [inventory-design.md](../../inventory-design.md) §7, §8 and §11; [inventory-m1 README §3](../inventory-m1/README.md#3-rules-for-every-task) (posting rules: key order, `decreaseBalanceUnreserved`, no raw SQL outside `infra/posting.sql-escape.ts`).

- **The event list is a database check.** `outbox_event_name_chk` is built from `inventoryEventNames`, as `movement_type_chk` is from `coreMovementTypes`. Changing the list needs `pnpm exec nx run core-inventory:db:generate`; `db:migrate:check` does not catch the drift.
- **No new SQL function.** The append-only triggers reuse `inventory.reject_ledger_mutation()` (migration `0010_append_only_guard.sql`). Any new raw SQL, in a migration or in a `*.sql-escape.ts` file, needs review by the CTO office (rule 5).
- **No personal data in events** (design §13.1): no user id, no user name, no note.
- **Size:** source only, tests excluded, except INV-T33, INV-T33b and INV-T34, whose size is test code. Each task states its stop rule: **past it, stop and tell the planner.**

**Checks (every `core/inventory` task):**
- `pnpm exec nx run core-inventory:lint`, `:typecheck` and `:test`;
- `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`;
- a clean build of `core-inventory`;
- `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd`;
- the inventory word check.

`platform-write` and `platform-testing` tasks run their own project's lint, typecheck, test (alone: `test:local` skips `platform-write`) and integration test.

**Commit:** `<task id>: <title>.`, with no `Co-authored-by`. Never push.

## 4. Questions for the owner

| # | Question | Blocks | Default |
| --- | --- | --- | --- |
| CO-Q1 | **Where does the outbox live?** Design §7 says `platform/connect`; ADR-0012 says `core/integration`; neither is built | INV-T31, INV-T32 | A module-local table `inventory.outbox_event`, as workforce's `employment_event`. The future relay reads it through an inventory port |
| CO-Q2 | **Delivery state.** Fully append-only (the relay keeps its own "sent" rows), or a `published_at` set once, as workforce does (needs a new guard trigger function, CTO-office review)? | INV-T31 | Fully append-only, reusing the existing reject trigger. No new SQL function |
| CO-Q3 | **When is `status_changed` written?** | INV-T29, INV-T32 | For a movement with at least one line whose two keys sit on the **same location with a different status**. That covers `status_change` and its reversal, and excludes receipts |
| CO-Q4 | **Two-tenant suite for append-only tables:** extend `platform/testing` (TST-T02), or accept the hand-written ledger TC8/TC9? | TST-T02, INV-T31, INV-T34 | Extend it, so every inventory table is in the suite. If dropped, INV-T31 copies ledger TC8 instead |
| CO-Q5 | **Simulation budget.** Fixed seeds and runs in CI; the nightly thousands-of-seeds job; fault injection (dropped connection, clock skew, offline replay) | INV-T33, INV-T34 | CI: 3 fixed seeds, about 90 s per suite. The nightly job and fault injection are M3 work, not M1 |
| CO-Q6 | **Is "outbox events" met by writing the rows, with no relay** until the first listener (finance or the floor) is planned? | INV-T32 | Yes. The relay is its own task and copies `employment-exit-worker.ts` |
| CO-Q7 | **Should the other coded refusals** (`unit_not_convertible`, `not_supported_yet`, `disposition_required`) also put their code in the HTTP body? | INV-T30 | Not now: they carry the code, but the HTTP body stays `WRITE-001`/400 as today |
| CO-Q8 | **Purchasing's refusal codes have the same gap** (`core/contracts/src/purchasing-commands.ts:27`: "The transport for them is a separate change"). Is INV-T30's inventory-local carrier the pattern purchasing copies, or should platform `FieldError` gain an optional `code`? | INV-T30 | Inventory-local now (one module per task). A platform change needs its own task |

## 5. Not in this close-out

- An outbox relay or publisher; `reservation_changed`, `lot_created` and `count_posted` events (M2, M3).
- The nightly seed job, fault injection and the nightly I1/I2 reconciliation job (design §11 "In production").
- Machine tokens used as field messages (`problem.problem` in `create-stock.ts:90` and `post-placement.ts:61`): a follow-up for the translation catalogue.
- The SQLSTATE pattern `^\d{5}$` in `platform/testing`'s `postgresCode` and in inventory's `tests/integration/postgres-expect.ts`. It misses every state that holds a letter (`40P01`, `22P02`, `P0001`). No test fails today, because every state they check is all digits. A small `platform/testing` task fixes and exports `postgresCode`; inventory's helper then reuses it.
