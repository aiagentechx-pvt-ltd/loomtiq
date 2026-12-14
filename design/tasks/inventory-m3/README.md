# Inventory M3: demand

Written by Claude Code (planner), 3 Dec 2026, as an **outline**. These are not ready tasks. M2 (lots, serials, handling units, genealogy) is being planned at the same time, and most of M3 builds on M2's key shapes. Full task files are written once M2's contracts merge.

**Status:** outline. Waiting on the M2 contracts, ADR-A (transfers between branches) and the owner's answers in §5.

## 1. Where M3 stands

[Inventory design §14](../../inventory-design.md#14-delivery-milestones) scopes M3 as: reservations, allocation strategies, picking, counting, quality hold and release, subcontracting, branch transfers. **Exit:** I4 passes in simulation, and the mutation score on the posting engine is at least 80%.

| Piece | What exists (paths checked) | What is missing |
| --- | --- | --- |
| Reserved quantity on a balance | `balance.reserved_base` with check `>= 0` (`core/inventory/infra/schema.ts`); `decreaseBalanceUnreserved` refuses to take reserved stock (`core/inventory/infra/posting.sql-escape.ts`); `readBalances` returns `reserved` (`core/inventory/infra/balance-repository.ts`) | Nothing writes `reserved_base`. There is no raw SQL to reserve, release, or take a pick from reserved stock |
| Available to promise | `reserved` and `availableToPromise` are nullable in `core/contracts/src/inventory-read.ts`. `core/inventory/application/read-stock.ts` returns `reserved: null` and treats on-hand as available | The calculation (balance − hard reservations − open picks; soft reservations counted in available-to-promise only) and the `AvailableToPromise` query |
| Reservation, allocation, picking | — | `reservation` and `pick_task` tables. Commands `Reserve`, `ReleaseReservation`, `Allocate`, `ConfirmPick`. The strategy registry. Decision key `inventory.allocation_policy`. Apparel default policy |
| Counting | Adjustment posts in both directions (INV-T24) | `count_document` and `count_line`, the count commands, and variance approval |
| Quality hold and release | **Mostly built.** Inventory refuses to move stock out of `awaiting_qc` without a disposition id (`core/inventory/application/post-status-change.ts`). Quality releases and rejects through `ports.changeStockStatus` (`core/quality/application/decide-disposition.ts`). ADR-0026 splits this milestone item: inventory posts the status change, quality decides | A hold with a release-after time (quality-design §4.6). `releaseAfter` appears nowhere in `core/`. A check that the disposition id exists (left open by INV-T15). Separation of duties between placing and releasing a hold (§13) |
| Subcontracting | Location type `subcontractor` (`core/inventory/domain/location-type.ts`) | Movement types `subcontract_send` and `subcontract_receive`. `location` has no vendor link, although §6.8 says one subcontractor location per vendor and branch. `core/subcontracting` (in the platform plan) is verified absent |
| Branch transfers | Location type `in_transit`, one per branch (`location_one_per_branch_type_uidx`) | Movement types `transfer_out` and `transfer_in`. **A model gap:** both movement-line foreign keys to the stock key include `branch_id`, so one line cannot cross branches. §6.3 ("branch A storage → `in_transit` → branch B receiving") needs ADR-A |
| Simulation (design §11, test layer 2) | `fast-check` 4.10.2 is in the root `package.json` | No simulation, property or invariant tests in `core/inventory/tests`. M1's simulation exit therefore looks unmet too |
| Mutation testing | Stryker 10.1.1 is in the root `package.json`; the only config is `platform/schema/stryker.config.json` | No `core-inventory` Stryker config |
| Scheduled jobs | `platform/jobs` (DBOS workflows) | No scheduling (no match for `schedul` or `cron` in `platform/jobs`). Nothing in `products/` calls `startJobs` or `migrateJobsSchema` |
| Movement types not yet registered | — | `transfer_out`, `transfer_in`, `subcontract_send`, `subcontract_receive`, `return_to_vendor`, `customer_return`, `order_transfer`. None is in `core/inventory/domain/movement-type.ts` |
| Demand modules | — | Verified absent: `core/production`, `core/shipping`, `core/subcontracting`, an approvals module, and any project under `products/loomtiq/modules/`. Nothing in the product creates demand yet (M3-Q1) |

## 2. The tasks (outline)

Readiness words:
- **Plannable now:** needs nothing from M2.
- **M2 contracts:** not ready until the M2 contracts merge.
- **M2 schema:** not ready until M2's inventory schema tasks merge. Only one schema task may be open per module at a time.
- **Blocked:** waits on an ADR or an owner question.

| Task | What | Module | Size | Depends on | Readiness |
| --- | --- | --- | --- | --- | --- |
| INV-M3-T01 | **Moved to the M1 close-out:** the simulation harness and I1, I2, I3, I5 are [INV-T33](../inventory-m1-closeout/INV-T33-simulation-i1-i5.md) | — | — | — | Done there |
| INV-M3-T02 | **Partly moved to the M1 close-out:** I6, I7 and concurrent pairs are [INV-T34](../inventory-m1-closeout/INV-T34-simulation-i6-i7.md). What stays in M3: fault injection (dropped connection, clock skew, offline device replay) and the nightly many-seed job | `core/inventory` (tests) | M | INV-T34, T05 | Plannable after INV-T34 |
| INV-M3-T03 | Stryker config for `core-inventory`, copied from `platform/schema/stryker.config.json`. Mutates the posting engine only (`application/move-stock.ts`, `post-*.ts`, `create-stock.ts`, `domain/movement-type.ts`). Records a baseline score. Not part of the pull-request gate | `core/inventory` | S | — | Plannable now (M3-Q10) |
| INV-M3-T04 | Scheduled workflows in `@loomtiq/jobs`. A module registers a schedule without importing DBOS | `platform/jobs` | M | — | Plannable now |
| INV-M3-T05 | Host wiring: `migrateJobsSchema` in the migration step, `startJobs` and `stopJobs` at boot. Edits shared files, so it runs alone | `products/loomtiq/apps/api` | S | T04 | Plannable now |
| INV-M3-T06 | Contract: `Reserve` (soft or hard, partial dimension spec, expiry, demand reference), `ReleaseReservation`, the reservation read, the `AvailableToPromise` query, errors | `core/contracts` | M | M3-Q1, M3-Q2 | M2 contracts (the dimension spec names lot, handling unit and attributes) |
| INV-M3-T07 | Contract: `Allocate` (preview, then commit), override with a reason, the pick-task read, `ConfirmPick` | `core/contracts` | M | T06 | M2 contracts |
| INV-M3-T08 | **Replaced by CNT (#435–#450):** see [ADR-0029](../../decisions/0029-stock-count-with-freeze.md). Was: Contract: count document (ad hoc, cycle or blind), record counted lines, post count, approve variance | `core/contracts` | M | M3-Q6 | M2 contracts (counting a roll or a carton) |
| INV-M3-T09 | Contract: `SendToSubcontractor`, `ReceiveFromSubcontractor` (same item or a changed item), `TransferBetweenBranches` (out and in), and creating a subcontractor location | `core/contracts` | M | ADR-A, M3-Q4, M3-Q9 | Blocked: ADR-A |
| INV-M3-T10 | Register the M3 movement types and their permissions. Regenerate `movement_type_chk` with `pnpm exec nx run core-inventory:db:generate` (INV-T22 missed this; `db:migrate:check` doesn't catch it). If M2 registers `pack` and `unpack`, this follows M2's migration | `core/inventory` (domain, infra) | S | T09 | M2 schema; changes the schema |
| INV-M3-T11 | Schema: `reservation` (forced RLS, standard columns, two-tenant suite) | `core/inventory` | M | T06, T10 | M2 schema; changes the schema |
| INV-M3-T12 | `Reserve` and `ReleaseReservation`. Two new raw statements in `infra/posting.sql-escape.ts`: a conditional reserve (`qty_base - reserved_base - delta >= 0`, available status only) and a release. **Needs CTO office review (rule 5)** | `core/inventory` | M | T11 | M2 contracts |
| INV-M3-T13 | Available to promise: fill `reserved` and `availableToPromise` in `application/read-stock.ts`; add the `AvailableToPromise` query | `core/inventory` | M | T12 | M2 contracts |
| INV-M3-T14 | Reservation expiry job: releases expired reservations through the same command | `core/inventory` | S | T12, T05 | M2 contracts |
| INV-M3-T15 | Allocation pipeline (eligibility, consistency, order, tie-break) and its strategy registry, with the strategies that need no M2: FIFO by first receipt instant per key, nearest location, tie-break by stock key id. fast-check properties: deterministic, never takes ineligible stock | `core/inventory` (domain) | M | T07 | M2 contracts (strategy input shape); no schema |
| INV-M3-T16a | Eligibility and requirement predicates: expiry, retest, shelf life at the demand's required date, segment match, and equals, one of, between, ± percent. Reads the handling unit's attribute first, then the lot's | `core/inventory` (domain) | M | T15 | M2 contracts |
| INV-M3-T16b | Consistency (same lot, same allocation-key attribute) and the M2 orders: FEFO, fewest handling units, smallest remnant | `core/inventory` (domain) | M | T16a | M2 contracts |
| INV-M3-T17 | `Allocate`: reads the policy from `inventory.allocation_policy` (`platform/rules`); preview with a reason per candidate; override with a reason that never breaks eligibility; makes hard reservations that record the policy id and version; freezing a whole handling unit | `core/inventory` | M | T12, T15 | M2 contracts |
| INV-M3-T18 | Apparel default allocation policy (shade-consistent, then FIFO) as pack data | `packs/industry/apparel` | S | T17 | Blocked: M3-Q5 |
| INV-M3-T19 | Schema: `pick_task` | `core/inventory` | S | T11 | M2 schema; changes the schema |
| INV-M3-T20 | Pick tasks from a hard reservation. `ConfirmPick` posts the movement and consumes the reservation in one transaction. New raw statement `decreaseBalanceReserved` (`reserved_base - delta >= 0`). **CTO office review** | `core/inventory` | M | T19, T17 | M2 contracts |
| INV-M3-T21 | **Replaced by CNT (#435–#450):** see [ADR-0029](../../decisions/0029-stock-count-with-freeze.md). Was: Schema: `count_document` and `count_line` | `core/inventory` | M | T08, T19 | M2 schema; changes the schema |
| INV-M3-T22 | **Replaced by CNT (#435–#450):** see [ADR-0029](../../decisions/0029-stock-count-with-freeze.md). Was: Count commands: create the document, record lines, compare with the balance at the count instant. That balance is the current balance minus the ledger lines posted after the count instant, so no snapshot is needed. A blind count hides the expected quantity | `core/inventory` | M | T21 | M2 contracts |
| INV-M3-T23 | **Replaced by CNT (#435–#450):** see [ADR-0029](../../decisions/0029-stock-count-with-freeze.md). Was: Post a count: each variance becomes an adjustment line with a reason. A variance above the threshold needs the approve permission and an approver who is not the counter (D31, as purchasing does) | `core/inventory` | M | T22 | Blocked: M3-Q6 |
| INV-M3-T24 | Schema: a subcontractor location's vendor (a checked party id), unique per vendor and branch | `core/inventory` | S | T09, T21 | Blocked: ADR-A or M3-Q9; changes the schema |
| INV-M3-T25 | Subcontract send (copies `application/place-stock.ts`) and receive. A same-item receive uses the placement shape; an item-changed receive uses the production shape (copies `application/production-report.ts`), with M2 genealogy | `core/inventory` | M | T24, T10 | M2 contracts |
| INV-M3-T26 | Branch transfer out and in, in the shape ADR-A decides | `core/inventory` | M (may split) | ADR-A, T10 | Blocked: ADR-A |
| INV-M3-T27 | A hold with a release-after time, and the job that acts on it | `core/inventory` or `core/quality` (M3-Q3 decides) | M | T05 | Blocked: M3-Q3 |
| INV-M3-T28 | HTTP routes and client: reservations, available to promise, allocation, picks | `core/inventory` (api, ui) | M | T13, T17, T20 | M2 contracts |
| INV-M3-T29 | HTTP routes and client: subcontracting and branch transfers. **The count half is replaced by CNT (#435–#450)** (ADR-0029) | `core/inventory` (api, ui) | M | T23, T25, T26 | Blocked with its dependencies |
| INV-M3-T30 | Simulation with reservations and picks: **I4** (hard reservations never exceed the available balance) | `core/inventory` (tests) | M | T02, T20 | M3 exit |
| INV-M3-T31+ | Mutation score of at least 80%: tests that kill surviving mutants, one batch of files per task, sized from the T03 baseline | `core/inventory` (tests) | M each | T03, posting tasks | M3 exit |

**Order and what runs in parallel.**
- **Now, before M2 merges, four lanes can run together:**
  - T01 → T02 (inventory tests);
  - T03 (inventory config; tests only, so it can share the module with T01);
  - T04 → T05 (platform, then host; T05 runs alone);
  - writing ADR-A.
- **After the M2 contracts merge:**
  - contracts T06 → T07, and T08 alongside (at most two open in `core/contracts`); T09 after ADR-A.
  - T15 and T16a/b are domain-only, so they can run next to the schema chain.
- **Inventory schema chain, strictly one at a time, after M2's own:** T10 → T11 → T19 → T21 → T24.
- **Inventory application queue, one implementer, as in M1:** T12 → T13 → T14 → T17 → T20 → T22 → T23 → T25 → T26 → T27 → T28 → T29.
- **Exit:** T30 and T31+ last.

## 3. Rules for every task

Same as [M1 §3](../inventory-m1/README.md#3-rules-for-every-task): copy files, posting rules, the branch and replay tests, the 560-line stop rule, checks. Three additions:
- A new raw statement in `posting.sql-escape.ts` is named in the task and reviewed by the CTO office before merge.
- Every new movement type regenerates the type check.
- A job runs through `@loomtiq/jobs` only, never DBOS directly.

## 4. ADRs needed

| ADR | Decides | Blocks |
| --- | --- | --- |
| **ADR-A: transfers between branches** | Which branch owns the `in_transit` stock. One movement per branch, joined by a new pair of virtual source and sink, or something else. Who may post the receipt at branch B under row-level security and the branch write scope. How I1 (conservation) still holds | T09, T24 (if subcontract shares the shape), T26 |

No ADR is needed for reservations, allocation or counting: design §6.12 and §6.16 and ADR-0011 are accepted.

## 5. Questions for the owner

| # | Question | Blocks | Choices (default first) |
| --- | --- | --- | --- |
| M3-Q1 | **Who creates demand?** No sales, production, shipping or cutting module exists. | T06 | (a) The reservation's demand reference is a checked id from any module or an outside floor system, posted over HTTP. (b) Wait for the first demand module |
| M3-Q2 | **Segments** (ADR-0011 §2, `order_transfer`). `stock_key.segment_id` exists with no table. In M3? | T06, T16a | (a) Later: eligibility treats a null segment as free stock. (b) In M3, with a segment table and `order_transfer` |
| M3-Q3 | **Release-after holds** (for example `fabric_relaxation`). Released automatically by a job, or only shown as due? Owned by inventory or quality? Does leaving such a hold need a disposition (ADR-0026 Q1 covers only `awaiting_qc`)? | T27 | (a) Quality stores the time; a job in quality makes a disposition when it is due. (b) Inventory stores it on the status-change movement and releases by itself |
| M3-Q4 | **`return_to_vendor` and `customer_return`.** Quality-design §4.7 follows a reject with a return or a scrap. In M3? | T09, T10 | (a) `return_to_vendor` in M3, `customer_return` later. (b) Both later |
| M3-Q5 | **How a pack seeds decision tables.** ADR-0024 version 0 doesn't cover `platform/rules` data. | T18 | (a) An ADR-0024 amendment: the pack carries decision documents that the host publishes per tenant. (b) Seed with `seedTenantDecisions` for now |
| M3-Q6 | **Count variance threshold, and cycle-count frequency.** ABC classification by value needs M4. | T08, T23 (replaced by CNT; **stays open**: the threshold approval is not in the CNT phase, ADR-0029 D9) | (a) Threshold in a decision table. Cycle frequency set by hand per location or item class until M4. (b) A setting |
| M3-Q7 | **Separation of duties for holds** (§13: the person who places a hold doesn't release it, "where the pack requires"). In M3? | T27 | (a) Later. (b) In M3, as a pack flag |
| M3-Q8 | **Does inventory check that a disposition id exists**, through a port into quality? | Could be a small task after T27 | (a) No: quality is the only caller (today's behaviour). (b) Yes |
| M3-Q9 | **Subcontract documents.** `core/subcontracting` is in the platform plan but absent. Does M3 ship only the movements and the subcontractor location? Country-specific subcontracting documents go to packs or an edition (rule 8). | T09, T24 | (a) Movements only. (b) Plan `core/subcontracting` too |
| M3-Q10 | **Mutation testing runtime.** The posting engine is covered mostly by integration tests on PostgreSQL, so Stryker runs will be slow. | T03, T31+ | (a) Nightly target, not the pull-request gate. (b) Add unit tests first, then mutate |
| M3-Q11 | **Outbox events** (`inventory.reservation_changed.v1`, `inventory.count_posted.v1`). M1-Q4 deferred them, and no outbox exists. | none in M3 | Default: still deferred |

## 6. Not in M3

- **Screens:** allocation board (INV-04), pick and count screens, the storekeeper task list, and the mobile flows. Planned as a UI epic after T28 and T29.
- **The approvals module:** D31 checks are used until it exists.
- **Valuation, snapshots, as-of queries:** M4.
- **Striped balances and ledger partitioning:** still open from INV-T04.

## 7. Notes for the tech lead

- **The allocation policy is read outside the posting transaction.** `DecisionService.evaluate` opens its own tenant session (`platform/rules/src/decision-service.ts`). That's acceptable because each reservation records the policy id and version; INV-M3-T17 should state it.
- **`awaiting_qc` is a literal in core code** (`core/inventory/application/post-status-change.ts`). ADR-0026 allows it, but it is a pack reason word in core (rule 8). Revisit if the paints pack uses another word.
