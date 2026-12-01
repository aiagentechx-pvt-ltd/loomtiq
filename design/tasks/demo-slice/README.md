# Demo slice: one happy path that posts for real

Planned on 1 Dec 2026. The owner asked for a client demo with real database posting. This folder holds the 21 tasks of that slice and the rules they share. Each task file is the plan for that task.

**The flow:** a seeded purchase order → the receiving screen confirms a goods receipt → in one transaction, inventory posts "QC pending" stock and quality opens an inspection request → the inspector releases or rejects it → inventory changes the status → the stock explorer reads the real ledger.

**Out of the slice:** put-away, lots and handling units, reversals, standards, sampling, scoring, PO screens and import, gate, supplier and item screens, the INV-T04 spike, valuation.

## The planner's answers (binding)

| Q | Answer |
| --- | --- |
| Q1 | Yes. The receive result is widened per line (`toStockKeyId`, `status`, `statusReason`), and the inspection request gets a nullable `stockKeyId` |
| Q2 | A request is created `ready` and decided from `ready` or `awaiting_decision`. `needs_standard` comes back with standards |
| Q3 | Yes, reorder the apparel pack's rules (PACK-T01), so stock in `quality_hold` with `awaiting_qc` shows "QC pending" wherever it sits |
| Q4 | As drafted: the seed acts as the signed-in demo user with real grants, and stops if a key is missing. Split HOST-2 into an org seed and a data seed if it grows |
| Q5 | No month partitioning of the ledger in the slice. It is recorded here and settled before production (INV-T04) |
| Q6 | Use the merged paths `/v1/inventory/movements/receipt` and `/v1/inventory/movements/status-change` |
| Q7 | Accept all of the purchasing simplifications |
| Q8 | One role per party, as a column |
| Q9 | `OPERATIONS_MODULES`. The feature key is `food-ops` |
| Q10 | Accept both shortcuts: the host reads the pack files from a constant root, and the receiving page holds a small neutral list of reasons |
| Q11 | The main lane finishes PUR-T01b first, then INV-T13 |
| Q12 | The trimmed [QA-T01b](QA-T01b.md) here replaces `design/tasks/inspection/QA-T01b-…`. QA-T00c and QA-T00d stay for later |

### Rules binding every task (paste at the end of every issue)

- **Ports, not imports.** Inventory, purchasing and quality import no peer module (rule 6). The host wires one port object per module, in one file that both `AppModule` and the seed import.
  - Cross-module call port: `{ executeNested, branchId, command } -> result`. `executeNested` is `CommandSession<unknown>['executeNested']` from `@loomtiq/write`.
  - The host implements it as `call.executeNested(<other module's command factory>({ branchId, ... }), call.command)`.
- **Factories close over the request.** A command factory such as `receiveStockCommand({ branchId, companyId, ports, granted })` is exported from the module's `index.ts`. The branch is the principal's active branch, never a body field. The command checks it is in `scope.branchIds`.
- **Nested permissions.** Each nested command checks its own permission.
  - The clerk needs `inventory.receipt.save` and `quality.request.save`.
  - The inspector needs `inventory.status-change.save`.
- **Derived command ids.** Nested command ids come from `deriveCommandId(outerCommandId, purpose)` (WRT-T04).
- **Refusals.** A business refusal is thrown as `WriteError(WriteErrorCode.invalid, …, { fields: [{ field, message }] })` with the message constants from `core/contracts` (Q13).
- **Repositories.** A repository function lands in the task that first calls it. No knip or jscpd ignore. If either tool reports a problem, stop and tell the planner.
- **Size stop.** Non-test source only. Over the stated stop line, stop and name the split.
- **Never** hand-edit a generated file, `pnpm-lock.yaml` or a merged migration. Never use `as`, `any` or `!`.
- **A new module's first migration** (PUR-T02, QA-T02). The owner decided this on 1 Dec 2026, as a standing rule until the generator fix G03.
  - **What to remove.** Delete the generated `CREATE SCHEMA "<module>";` line and its `--> statement-breakpoint` line from that module's first, unmerged migration. Leave the rest as generated, and say so in the commit body.
  - **Why it's safe.** The migration role can't create schemas, because the platform does. The snapshot keeps the schema, so later generated migrations stay correct.
  - **No other hand edits.** Generated SQL and merged migrations are never changed otherwise.
  - **No schema-marker migration.** It doesn't help: Drizzle doesn't record a schema without tables.
- **Posting SQL.** The owner, as the CTO office, approved on 1 Dec 2026 the two statements under "The `posting.sql-escape.ts` statements" below. INV-T14 and INV-T15 add them exactly as written.
- **One heavy job at a time.** Integration tests share one Postgres template, so DB tasks queue on the machine.

### Check commands (each task's last TC lists these with its project name)

```
lint / typecheck / unit : pnpm exec nx run <P>:lint ; <P>:typecheck ; <P>:test
integration (DB)        : pnpm db:setup:native ; pnpm exec nx run <P>:integration-test --skip-nx-cache
schema (DB)             : pnpm db:reset:native && pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check
                          (new tables listed forced and restricted; a second db:migrate applies nothing)
clean build             : delete the dist folders of <P> and of each project in its build dependsOn,
                          then pnpm exec nx run <P>:build --skip-nx-cache
readability             : node tools/readability/check-baselines.mjs ; pnpm readability:knip-jscpd
word check inventory    : git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|erp" -- core/inventory ':!core/inventory/tests/apparel-stock-states.spec.ts'
word check others       : git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/<module>
```

---

## Dependency graph and lanes

```
Roots (no dependency):  DEMO-C1   WRT-T04   REF-T01   PACK-T01   INV-T13   PUR-T02

Main lane (inventory, strict, all DB):
  INV-T13 -> INV-T14 -> INV-T15 -> INV-T16 -> INV-T17 -> HOST-1
              ^ needs DEMO-C1

Lane A (purchasing, party):
  PUR-T02 -> MD-T03 -> PUR-T03 -> PUR-T04 -> PUR-T05 -> HOST-2
                        PUR-T04 needs DEMO-C1 + WRT-T04
                        HOST-2 needs HOST-1 and every command factory

Lane B (contracts, quality, screens):
  DEMO-C1 -> WRT-T04 -> REF-T01 -> PACK-T01 -> QA-T02 -> QA-T03 -> QA-T01b -> PUR-T06 -> HOST-3
              QA-T02, QA-T03 need DEMO-C1; QA-T03 needs WRT-T04
              QA-T01b needs DEMO-C1; PUR-T06 needs PUR-T01b + PUR-T05
              HOST-3 needs HOST-1, INV-T17, PUR-T06, QA-T01b, PUR-T01b
```

**Ready to start at once:** DEMO-C1 (lane B), INV-T13 (main lane), PUR-T02 (lane A). **INV-T14** also needs DEMO-C1 merged.

**Tasks that need the database:**

| Task | DB needed |
| --- | --- |
| INV-T13, T14, T15, T16, T17 | yes |
| MD-T03 | yes |
| PUR-T02, T03, T04, T05 | yes |
| QA-T02, QA-T03 | yes |
| REF-T01 | yes |
| HOST-1, HOST-2 | yes (HOST-2 also needs IAM running) |
| DEMO-C1, WRT-T04, PACK-T01, QA-T01b, PUR-T06, HOST-3, PUR-T01b | no |

Run the DB tasks one at a time per machine.

**PUR-T01b (the receiving screen).** It is not on `main` yet. The main lane finishes it first (UI only, no DB). If it has not started, lane B takes it (Q11).

**Critical path:** DEMO-C1 -> INV-T14 -> T15 -> T16 -> T17 -> HOST-1 -> HOST-2 -> HOST-3 (the demo needs all of it). HOST-2 and HOST-3 can start as soon as HOST-1 is merged. Lane A's PUR-T05 and lane B's QA-T03 must be merged before HOST-1 starts.

**If time runs short (cut list, in order):**
1. Drop `GET /stock/{id}` and the ledger-side filters (INV-T16).
2. Drop the discard command (PUR-T04).
3. Drop the storekeeper home page (HOST-3).
4. Drop the approval-beyond-tolerance checks (PUR-T04); the happy path does not need them, but PUR-T01b's tests assume the API refuses them.

---


## The `posting.sql-escape.ts` statements (CTO office review)

Only these two statements are raw SQL. Both live in one file, `core/inventory/infra/posting.sql-escape.ts` (INV-T14 adds the first, INV-T15 the second). Every value is a bound parameter, never concatenated. Table and column names are fixed text. The row-level policies apply to both, and callers run them inside the command's transaction, as the application role.

**1. `increaseBalance`: add to a balance (the upsert).** *Why raw:* an atomic `qty_base = qty_base + excluded.qty_base` on conflict, with a version bump, cannot be written cleanly with the query builder. This is design 6.13 and 8, step 5.
```sql
insert into inventory.balance
  (tenant_id, branch_id, stock_key_id, stripe, qty_base, reserved_base, version,
   created_at, created_by, updated_at, updated_by)
values ($1, $2, $3, 0, $4::numeric, 0, 1, $5, $6, $5, $6)
on conflict (tenant_id, stock_key_id, stripe)
do update set qty_base    = inventory.balance.qty_base + excluded.qty_base,
              version     = inventory.balance.version + 1,
              updated_at  = excluded.updated_at,
              updated_by  = excluded.updated_by
returning qty_base
```
Stripe is always 0 in the slice.

**2. `decreaseBalanceUnreserved`: the conditional decrement.** *Why raw:* the condition and the update must be one atomic statement, so two callers cannot both take the last stock, with no explicit lock (design 6.13).
```sql
update inventory.balance
   set qty_base   = qty_base - $4::numeric,
       version    = version + 1,
       updated_at = $5,
       updated_by = $6
 where tenant_id    = $1
   and stock_key_id = $2
   and branch_id    = $3
   and stripe       = 0
   and qty_base - reserved_base - $4::numeric >= 0
returning qty_base
```
No row returned means the condition failed. The command then reads the unreserved quantity with `readBalances` (the query builder) and refuses with `insufficient_stock`. Negative stock is refused for every physical location in the slice.

Everything else stays in the query builder: stock key interning (`onConflictDoNothing`), the lazy supplier virtual location (`onConflictDoNothing` on the existing partial unique index), and the movement and line inserts. The keys of one command are sorted by id before any balance statement, in TypeScript, so two commands cannot deadlock.

---
