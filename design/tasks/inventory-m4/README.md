# Inventory M4: value and history

Written by Claude Code (planner), 3 Dec 2026, as an **outline**. Most tasks wait on ADR-V (the valuation model) and on M4-Q1. Several also wait on M2 and M3.

**Status:** outline. The exit, as written, has no receiver (§1).

## 1. Where M4 stands

**Scope** ([design §14](../../inventory-design.md#14-delivery-milestones)): cost layers (FIFO and moving average), valuation to finance-core, snapshots and as-of queries, reporting read models. **Exit:** the nightly general-ledger reconciliation is clean on the golden datasets.

| Piece | What exists (paths checked) | What is missing |
| --- | --- | --- |
| Cost on inbound stock | Opening balance takes an optional `unitCost` (`core/contracts/src/inventory-commands.ts`) and refuses it with `not_supported_yet` (`core/inventory/application/post-opening.ts`, line 45; M1-Q1). Purchase order lines store `unit_price_amount` and `unit_price_currency` (`core/purchasing/infra/schema.ts`) | Receipt lines carry no cost. `core/purchasing/application/goods-receipt-confirm.ts` sends no price to `receiveStock` |
| Valuation flag per type | `affectsValuation` on every movement type (`core/inventory/domain/movement-type.ts`) | `cost_layer` and `valuation_entry`. The FIFO and moving-average maths. Where the method is chosen per item and company |
| Company and currency | Inventory rows carry `branch_id` only (`platform/tenancy/src/columns.ts`, `branchScopeColumns`) | A company's valuation currency and exchange rates: verified absent in `core/org`, `core/reference` and `platform/money`. Branch-to-company lookup for valuation and periods |
| Finance-core | Account groups, ledgers and parties only (`core/finance-core/infra/schema.ts`). Its `AGENTS.md`: "Postings, vouchers and balances are not here: they come with finance in R6" | Any journal or posting to receive valuation |
| Outbox | — | Verified absent: `platform/connect` and `core/integration`. Design §7 says inventory writes its outbox "through `platform/connect`", while ADR-0012 puts the outbox in `core/integration` |
| Periods | `platform/periods` with `lockPostingPeriod` | Inventory posting never calls it (no `@loomtiq/periods` import in `core/`), so backdating into a closed period is not refused (§6.14) |
| Snapshots, as-of | `org.branch.time_zone` and `branchTimeZone` (`core/org/application/branch-time-zone.ts`) | `balance_snapshot`, the daily job, the as-of reads, and the scheduler (M3-T04, T05) |
| Ledger partitioning | `movement` and `movement_line` are plain tables (`core/inventory/infra/schema.ts`) | Monthly partitions, and the job that adds them ahead. Depends on what the INV-T04 spike decided |
| Read models | Stock, summary and ledger reads (`application/read-*.ts`) | Stock ageing, stock value, expiring stock, movement summary. `core/reporting` (platform plan) is verified absent |
| Golden datasets, import toolkit | — | Neither found |

## 2. The tasks (outline)

| Task | What | Module | Size | Depends on | Readiness |
| --- | --- | --- | --- | --- | --- |
| INV-M4-T01 | Period lock on every posting: the business date must fall in an open period (`lockPostingPeriod`), else `period_closed`. The company comes from the branch through a host port | `core/inventory` | M | — | Plannable now. Could move into M3 (M4-Q8) |
| INV-M4-T02 | Contract: optional `unitCost` on receipt lines; valuation reads (stock value, cost layers, valuation entries); `asOf` on the on-hand query; errors | `core/contracts` | M | ADR-V | Blocked: ADR-V |
| INV-M4-T03 | Valuation maths: consuming FIFO layers, the moving average, rounding to the currency's minor unit. Pure functions on decimal strings, with fast-check properties | `core/inventory` (domain) | M | ADR-V | Blocked: ADR-V; no schema |
| INV-M4-T04 | Schema: `cost_layer` and `valuation_entry`, append-only like the ledger (copy migration `0010_append_only_guard.sql`). The method setting, if ADR-V puts it in inventory | `core/inventory` | M | T02, end of the M3 schema chain | Changes the schema |
| INV-M4-T05 | Value inbound stock: receipt and opening balance create layers in the posting transaction (design §8 step 7). Lift the `unitCost` refusal in `post-opening.ts`. Customer-supplied and consigned stock is not valued | `core/inventory` | M | T03, T04 | — |
| INV-M4-T06 | Purchasing sends the purchase order line's unit price on `receiveStock` | `core/purchasing` | S | T02, T05 | Blocked: M4-Q2 (foreign currency) |
| INV-M4-T07 | Value outbound stock: general issue, ship, scrap, adjustments in both directions, count variances | `core/inventory` | M | T05 | Blocked: M4-Q5 (cost of a gain) |
| INV-M4-T08 | Value production reports (output cost from consumed cost) and reversals (mirror the original's entries) | `core/inventory` | M | T07 | Blocked: M4-Q4 |
| INV-M4-T09 | Value subcontract receipts and branch transfers (value travels through `in_transit`) | `core/inventory` | M | T08, M3-T25, M3-T26 | Blocked with M3 |
| INV-M4-T10 | Schema: `balance_snapshot` | `core/inventory` | M | T04 | Blocked: M4-Q7 (partitioning needs SQL that drizzle-kit doesn't generate) |
| INV-M4-T11 | Daily snapshot job after midnight in each branch's time zone (zones through a host port) | `core/inventory` | M | T10, M3-T05 | — |
| INV-M4-T12 | As-of reads: on-hand and value as of an instant = latest snapshot before it + ledger lines between | `core/inventory` | M | T11, T05 | — |
| INV-M4-T13 | Read models: stock ageing by status, stock value by item and location, movement summary per period | `core/inventory` (or `core/reporting`, M4-Q6) | M | T12 | Blocked: M4-Q6 |
| INV-M4-T14 | Read model: expiring stock | `core/inventory` | S | T13 | M2 contracts (lot expiry) |
| INV-M4-T15 | Nightly reconciliation: I1 and I2 for keys changed that day; layers against valuation entries; an alert that names the keys | `core/inventory` | M | T11, T07 | — |
| INV-M4-T16 | Monthly ledger partitions, and the job that adds them ahead | `core/inventory` | L | M4-Q7 | Blocked |
| INV-M4-T17 | Valuation to the general ledger: outbox row in the posting transaction, and a finance journal that receives it | Module to be decided (M4-Q1) | — | M4-Q1, ADR-F | Blocked |
| INV-M4-T18 | Golden apparel dataset, and the general-ledger reconciliation run on it | Module to be decided | L | T17, import toolkit | Blocked: M4-Q1, M4-Q9 |

**Order and what runs in parallel.**
- **Now:** T01. It changes no schema.
- **After ADR-V:**
  - T02 (contracts) and T03 (domain) in parallel;
  - schema chain T04 → T10 → T16;
  - application queue T05 → T06 (purchasing; can run beside T07) → T07 → T08 → T09 → T11 → T12 → T13 → T14 → T15.
- **T17 and T18** wait for M4-Q1.

## 3. ADRs needed

| ADR | Decides | Blocks |
| --- | --- | --- |
| **ADR-V: the valuation model** | Where the method is set (tracking policy, setting or decision table), and whether it may change. The company's valuation currency, and exchange rates for foreign-currency prices. The cost of production output and subcontract returns without standard cost. The cost of a positive adjustment or count gain. Value on production locations that may go negative. Transfers between companies. Rounding. Landed-cost revaluation in or out | T02, T03 and every valuation task |
| **ADR-F: finance handoff** | Settles the outbox owner (design §7 says `platform/connect`, ADR-0012 says `core/integration`). Which journal receives valuation entries, and what "reconciled" means | T17, T18 |
| **CTO decision: partition SQL** | Monthly partitions on the ledger and the snapshots need migration SQL that drizzle-kit doesn't generate (rule 5 and the generated-migrations rule) | T10, T16 |

## 4. Questions for the owner

| # | Question | Blocks | Choices |
| --- | --- | --- | --- |
| M4-Q1 | **Design §16 and platform-plan Q7: is valuation needed at the first apparel go-live?** Also: what does the exit reconcile against? Finance postings are R6 and no outbox exists. | T17, T18, the M4 exit | (a) Recommended: M4's exit becomes "inventory value reconciles to its own valuation entries", and posting to the general ledger becomes its own epic with finance. (b) Bring a minimal finance journal into finance-core now. (c) Reconcile against the client's ERP through an ADR-0012 connector |
| M4-Q2 | **Valuation currency and exchange rates.** None exist in the repository. | T02, T06 | (a) One currency per company, with foreign prices refused until rates exist. (b) Rates first |
| M4-Q3 | **Where the method is chosen** (FIFO or moving average, per item and company). | ADR-V | (a) Tracking policy. (b) Setting per company and item class |
| M4-Q4 | **Production output cost.** | T08 | (a) Sum of the consumed material cost only. (b) Add labour and overhead later |
| M4-Q5 | **Cost of a positive adjustment or count gain.** | T07 | (a) Current moving average, or the last FIFO layer. (b) Entered by the user |
| M4-Q6 | **Which reports, and does `core/reporting` own them?** | T13 | (a) Inventory reads, for the three reports in T13. (b) A reporting module |
| M4-Q7 | **Ledger and snapshot partitioning.** What did the INV-T04 spike decide? | T10, T16 | — |
| M4-Q8 | **Period lock in M3?** Backdating is open today. | T01 | (a) Yes, early. (b) With valuation |
| M4-Q9 | **Golden datasets.** Who supplies them, and is the import toolkit planned? | T18 | — |

## 5. Not in M4

- Standard cost and cost roll-ups (design §3 non-goals).
- Valuation screens (a UI epic).
- `rebuild-balances` (§11), unless the owner adds it.
- Paints (M5).

## 6. Notes for the tech lead

- **Stock keys have no company.** Design §6.3 and §9 say the stock key carries the company; inventory rows have only `branch_id`. Valuation per company and the period lock (INV-M4-T01) need a branch-to-company port from the host.
- **`core/finance-core/README.md` is stale:** it says "Product `loomtiq`", but `core/finance-core/project.json` is tagged `tier:core`. Fix the README before inventory depends on it.
