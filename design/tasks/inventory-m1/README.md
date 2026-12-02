# Inventory M1: the movements a production system needs

Written by Claude Code (planner), 2 Dec 2026, at the owner's request: "break M1 into tasks for cursor". The goal is that a production system can draw stock from loomtiq inventory and give it back. That system may be a client's current floor system or loomtiq's own floor later.

**Status:** ready. On 2 Dec 2026 the owner approved the INV-T21 contract and answered M1-Q1 with **(a)**: an optional `unitCost` now, refused until M4.

## 1. Where M1 stands

[Inventory design §14](../../inventory-design.md#14-delivery-milestones) lists M1 as: receipt, put-away, transfer, issue, ship, adjust, scrap, reverse and opening balance, with balances, the on-hand and ledger queries, and outbox events.

| Movement | Contract | Type registered | Posting | HTTP |
| --- | --- | --- | --- | --- |
| `receipt` | ✅ | ✅ | ✅ | ✅ |
| `status_change` | ✅ | ✅ | ✅ | ✅ |
| `put_away`, `transfer` | ✅ (result widened in INV-T21) | ✅ | ❌ INV-T23 | ❌ INV-T28 |
| `adjustment` (both directions) | ✅ | ✅ | ❌ INV-T24 | ❌ INV-T28 |
| `issue_production`, `return_production` | ❌ INV-T21 | ❌ INV-T22 | ❌ INV-T23 | ❌ INV-T28 |
| `issue_general`, `ship`, `scrap` | ❌ INV-T21 | ❌ INV-T22 | ❌ INV-T24 | ❌ INV-T28 |
| `opening_balance` | ❌ INV-T21 | ❌ INV-T22 | ❌ INV-T25 | ❌ INV-T28 |
| `production` (consume and output) | ❌ INV-T21 | ❌ INV-T22 | ❌ INV-T26 | ❌ INV-T28 |
| `reversal` | ❌ INV-T21 | ❌ INV-T22 | ❌ INV-T27 | ❌ INV-T28 |

**`production`** belongs to M2 in the design, which adds genealogy. It is pulled forward **without genealogy**. A production system that can only issue material leaves it sitting in WIP: it has to report what it consumed and what it made.

**Schema.** Only INV-T27 changes it: a unique index so a movement is reversed at most once. Everything else is already in place:
- `movement.reversal_of`;
- the virtual location types `customer`, `consumption`, `production_output`, `adjustment`, `scrap` and `opening`;
- the `production` location type.

**Permissions** reach the app without a host change. `products/loomtiq/apps/api/src/permissions.ts` spreads inventory's `permissions` export into the catalogue, and an administrator grants the new keys to roles on the Roles screen.

## 2. The tasks

Posting tasks are grouped by **shape**, not by movement type. Each shape is one piece of code, so the types inside a task share it (R10).

| Task | What | Shape | Module | Size | Depends on |
| --- | --- | --- | --- | --- | --- |
| [INV-T21](INV-T21-movement-contracts.md) | Command contracts, results and paths for the new types | — | `core/contracts` | S–M | Owner approves; M1-Q1 answered |
| [INV-T22](INV-T22-movement-types.md) | Register the new movement types and their permissions | — | `core/inventory` (domain) | S | INV-T21 |
| [INV-T23](INV-T23-move-between-places.md) | Put-away, transfer, issue to production, return from production | Physical → physical | `core/inventory` | M | INV-T22 |
| [INV-T24](INV-T24-out-to-a-sink.md) | Scrap, general issue, ship, and adjustment in both directions | Physical ↔ virtual, existing key | `core/inventory` | M | INV-T23 |
| [INV-T25](INV-T25-opening-balance.md) | Opening balance | Virtual source → physical, new keys | `core/inventory` | M | INV-T24 |
| [INV-T26](INV-T26-production-report.md) | Production report: consumption and output in one movement | Both, in one movement | `core/inventory` | M | INV-T25 |
| [INV-T27](INV-T27-reversal.md) | Reversal of a posted movement | Mirror of the original | `core/inventory` | M | INV-T26 |
| [INV-T28](INV-T28-movement-endpoints.md) | HTTP routes for every new command, and a command client | — | `core/inventory` (api, ui) | M | INV-T27 |

**Order.** The chain is strict from T23 to T28: each task touches `core/inventory/application`, and one implementer works the queue.

**Older plan.** These tasks replace INV-T18 to INV-T20 in [the inventory slice plan](../inventory/README.md):
- T18 and T19 were done as HOST-1 and HOST-3;
- T20 is now INV-T28.

## 3. Rules for every task

**Read first:** [inventory-design.md](../../inventory-design.md) §6.3, §6.8, §6.11 and §8.

**Copy this:**
- `application/post-status-change.ts` and `application/change-status.ts` for a command that moves existing stock;
- `application/post-receipt.ts` and `application/receive-stock.ts` for a command that creates stock keys;
- `infra/location-repository.ts` `ensureVirtualLocation` for a sink or a source.

**Posting rules:**
- **No raw SQL** outside `infra/posting.sql-escape.ts`. Reuse `increaseBalance` and `decreaseBalanceUnreserved`. A new function in that file needs the owner's review (rule 5).
- **Balances change in stock key order.** Sort the steps by stock key id, as `moveBalances` in `post-status-change.ts` and the receipt do, so that two commands can't deadlock.
- **Stock never goes negative.** A decrease uses `decreaseBalanceUnreserved` and refuses with `insufficient_stock`, naming the line (`lines.<n>.quantity`).
- **Every line is checked** with `checkMovementLine` against its type. A route the type doesn't allow is `route_not_allowed`, and a status it doesn't allow is refused, both naming the line.
- **Lots, handling units and variants** are still refused with `not_supported_yet` (M2).
- **The branch** comes from the session, never the body.
- **The registry is also a database check.** `movement_type_chk` in `infra/schema.ts` is built from `coreMovementTypes`. Any change to the list needs `pnpm exec nx run core-inventory:db:generate`, with the migration renamed to say what it does. `db:migrate:check` does **not** catch this drift. INV-T22 missed it; the fix is migration `0011_m1_movement_types`.
- **Lock order:** each posting command keeps the existing order. Results return one entry per command line, in the command's order.

**Tests every posting task adds:**
- a **branch test**: a stock key or location of another branch, or of another tenant, is refused and nothing is stored;
- a **replay test**: the same `commandId` and body returns the same result, and a changed body is `idempotency_conflict`.

**Size:** source only, tests excluded. **Stop rule: past 560 lines, stop and tell the planner.**

**Checks:**
- `pnpm exec nx run core-inventory:lint`, `:typecheck` and `:test`;
- `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`;
- a clean build of `core-inventory`;
- `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd`;
- the inventory word check.

**Commit:** `<task id>: <title>.` with no `Co-authored-by`. Never push.

## 4. Questions for the owner

| # | Question | Choices |
| --- | --- | --- |
| M1-Q1 | **Opening balance value.** ADR-0006 values opening stock at the imported unit cost, but cost layers are M4. | **(a) Recommended:** the contract takes an optional `unitCost` (money with its currency) now, and INV-T25 refuses it with `not_supported_yet` until M4. The import file format is then stable from day one. **(b)** The owner accepts quantity-only until M4. Costs are loaded separately at M4, with no second posting of quantities |
| M1-Q2 | **Cutover date.** Where does a branch's cutover business date live? | Default: no stored date yet. The `opening_balance` permission goes only to the onboarding role |
| M1-Q3 | **How does an outside floor system call loomtiq:** with a person's session, or a service account? | Default: outside M1. Each call carries a `commandId` made with `deriveCommandId` from the floor's document number (rule 11), so a resent call never posts twice. Service sign-in is its own task |
| M1-Q4 | **Outbox events** are in M1's scope in the design. Does anything need to listen yet? | Default: not in these tasks. They're added when the first listener, finance or the floor, is planned |

## 5. Not in M1

- Screens for put-away, transfer and adjustment: a separate UI task after INV-T28.
- Lots, rolls, shades, handling units and genealogy (M2).
- Reservations, allocation and picking (M3).
- Transfers between branches through `in_transit` (M3).
- Valuation and cost layers (M4).
- Reports such as rack utilisation (M4 read models).
