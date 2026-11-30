# Inventory, slice 1: the plan

The owner chose Inventory as the first part of the warehouse design to build (D7, 25 Nov 2026), and kept the core inventory model, with the design's stock-state words shown as apparel-pack labels (D8). This file is the plan for the first slice: the stock explorer (INV-02) and the storekeeper home (INV-01), and the core ledger behind them. The model is [inventory-design.md](../../inventory-design.md); the screens are mapped in [warehouse-ui](../warehouse-ui/README.md).

**Status:** planning. Nothing is queued yet. Model additions from the gap review are in [ADR-0011](../../decisions/0011-inventory-allocation-and-stock-segregation.md): the schema tasks follow it. Full task files are written for each task when it becomes ready.

## 1. What blocks what

| Blocker | What waits | Who clears it |
| --- | --- | --- |
| **R01** turns on the readability checks; loomtiq's own code may never be baselined | Every inventory task: written after R01, the checks catch problems as code is written | Runs first |

## 2. Two lanes

```text
After R01:

Screen lane (no Docker needed)           Backend lane (needs Docker + approval)
INV-T01 generator: core modules          INV-T04 M0 spike
INV-T02 read contract                    INV-T03 commands with receipts
INV-T09 stock explorer (memory API)      INV-T11 item, variant, location
INV-T10 storekeeper home (memory API)    INV-T12 stock key, balance
INV-T07 state classifier                 INV-T13 movement, movement line
INV-T08 apparel pack labels              INV-T14 posting: receipt, put-away, transfer
                                         INV-T15 adjust, change status
                                         INV-T16, T17 read API
              └────── INV-T18 register the module in the API ──────┘
                      INV-T19 the two pages in the web app
                      INV-T05, T20 movement commands and endpoints
```

- The screen lane builds against an in-memory API that follows the contract (the `core/org/ui/memory-branch-api.ts` pattern), so the screens are ready before real data exists.
- Screens take everything as props, so they don't depend on the shell (T02) or the theme (T03). They can be built in separate worktrees while another implementer does T03 and T02 in `main`; the planner merges between runs.
- The backend chain is strict (one open schema task per module): T11 → T12 → T13 → T14 → T15.

## 3. The tasks

| Task | What | Module | Size | Depends on |
| --- | --- | --- | --- | --- |
| [INV-T01](INV-T01-generator-core-modules.md) | The module generator creates core-tier modules (tags `tier:core`, `module:inventory`, a `ui/` project tagged `runtime:web`). Today it writes to `products/<product>/modules/` | `tools/workspace-plugin` | S | — |
| [INV-T02](INV-T02-read-contract.md) | The read contract (§4) | `core/contracts` | M | — |
| INV-T03 | `executeCommand`: multi-line commands with permission, validation, audit and the ADR-0008 receipt | `platform/write` | M | Docker |
| INV-T04 | M0 spike: stock-key interning, the conditional decrement under RLS at the §4.2 rates, striped hot keys, a month-partitioned ledger. Records whether to partition and stripe now | `core/inventory` (scratch database) | M | Docker |
| INV-T05 | Movement commands: receive, put away, transfer, adjust, change status | `core/contracts` | S | INV-T02 |
| INV-T06 | Domain: movement-type rules and base-unit conversion | `core/inventory` | M | INV-T01 |
| INV-T07 | Domain: the stock-state classifier, `(location type, status, reason) → state`, first matching rule wins, no match is "unclassified" | `core/inventory` | S | INV-T02, D13 |
| INV-T08 | The apparel pack's state labels and rules | `packs/industry/apparel` (new; see §6) | S | INV-T07 |
| INV-T09 | Stock explorer screen (INV-02) against the memory API | `core/inventory/ui` | M | INV-T02 |
| INV-T10 | Storekeeper home screen (INV-01): stock by state per unit and recent movements | `core/inventory/ui` | M | INV-T09; a KPI tile in `platform/ui` |
| INV-T11 | Schema: item, item variant, location | `core/inventory` | M | Docker |
| INV-T12 | Schema: stock key and balance | `core/inventory` | M | INV-T11 |
| INV-T13 | Schema: movement and movement line, append-only | `core/inventory` | M | INV-T12, INV-T04 |
| INV-T14 | Posting for receipt, put-away and transfer | `core/inventory` | L, may split | INV-T03, T06, T13 |
| INV-T15 | Adjust and change status | `core/inventory` | M | INV-T14 |
| INV-T16 | Read API: stock, stock summary, state labels | `core/inventory` | M | INV-T12, T07 |
| INV-T17 | Read API: ledger and stock-line detail | `core/inventory` | M | INV-T13, T16 |
| INV-T18 | Register the module in the API app (shared, hand-edited files: run alone) | `products/loomtiq/apps/api` | S | INV-T16 |
| INV-T19 | The two pages in the web app (shared registry: run alone) | `products/loomtiq/apps/web` | S | INV-T10, T18 |
| INV-T20 | Movement command endpoints | `core/inventory` | M | INV-T05, T15, T18 |

**Not in this slice, because they need design work first:** the movement hub (INV-03: documents with Draft → Approval → Done and approval by value; inventory-design has immutable postings and count approval only), the storekeeper's unified task list (INV-01: no home in inventory-design), the allocation board (INV-04: reservations are M3), and stock health (INV-MIS: ageing snapshots are M4).

## 4. The read contract for INV-01 and INV-02

All under `/v1/inventory`. The branch comes from the session. A quantity is `{ value: decimal string, unit: code }`, never a JavaScript number (rule 3). Instants are UTC; business dates are `YYYY-MM-DD` (rule 4). Lists use cursor paging (`pageSize` default 50, max 500, `pageToken`).

| Query | Request | Response | Serves |
| --- | --- | --- | --- |
| `GET /stock-state-labels` | — | `states[{ key, label, tone, order }]` | State tags and tiles |
| `GET /stock-summary` | `locationId?` | `rows[{ stateKey, unit, quantity, stockLineCount }]` | INV-01 stock by state, per unit |
| `GET /stock` | `search, itemId, variantId, locationId, status, stateKey, pageSize, pageToken` | `rows[stockLine], nextPageToken` | INV-02 table |
| `GET /stock/{stockKeyId}` | — | `stockLine` | INV-02 detail panel |
| `GET /ledger` | `stockKeyId` or `itemId`, `from?, to?, movementType?, pageSize, pageToken` | `rows[ledgerRow], nextPageToken` | INV-02 history; INV-01 recent movements |

- **`stockLine`:**
  - `stockKeyId`, `item {id, code, name}`, `variant {id, code, label} | null`, `location {id, code, type, path}`, `status`, `statusReason | null`, `stateKey`;
  - `onHand` (a quantity in the item's base unit), `reserved` (`null` until M3), `availableToPromise` (on-hand for `available` stock, `null` otherwise until M3);
  - `lot {id, code, attributes} | null` and `handlingUnit {id, code, typeKey, attributes} | null`;
  - `segment {id, code, kind} | null` (order-segregated stock, ADR-0011), and `statusReason` (already listed);
  - each attribute in `lot.attributes` and `handlingUnit.attributes` as `{ code, value, unit?, source: 'supplier' | 'measured' }`;
  - `lastMovementAt`.
- **Lots and handling units are in the contract now, as nullable.** Their shapes are already fixed in inventory-design §6.5 and §6.7: a roll is a handling unit of type `roll` with actual length, width, shade band and four-point score, and the dye lot is the lot. The memory API fills them with sample rolls, so INV-02 matches the approved screen design from the start; real values arrive with M2.
- **`ledgerRow`:** `movementId, lineId, movementType, postedAt, businessDate, from {locationId, code, status}, to {…}, quantity` (as entered), `baseQuantity, reasonCode | null, sourceDocument | null, postedBy, reversalOf | null`.

**What the approved screen design shows that this slice can't serve yet:**

| Screen | Field | Why |
| --- | --- | --- |
| INV-01 | Task counts and the task table; Start pick, Assign | No task model in inventory-design; pick and count are M3 |
| INV-01 | Allocated and Issued as stock buckets | Reservations are M3; issued stock has left, so it's a flow, not a balance |
| INV-01 | One number per state | Units differ, so the summary is per unit |
| INV-02 | Real lot, shade and roll values | M2 (shapes are in the contract, values from the memory API until then) |
| INV-02 | Allocate, Save view, Export, Reprint label | M3, or no model yet |
| INV-02 | Yards and cones | `platform/quantity` has no `YRD` or cone yet: a small task when fabric screens need it |

## 5. Decisions for the owner

- **D12:** the owner is the CTO office and approved inventory-design.md, ADR-0004's model, ADR-0008, ADR-0011 and ADR-0012 on 25 Nov 2026. Raw SQL files (`*.sql-escape.ts`, rule 5) are still reviewed one by one by the CTO office when written.
- **D13 QC pending versus QC hold:** decided 25 Nov. The status reason is part of the stock key (ADR-0011), so the screens show both states, as the approved screen design does.
- **Docker** (again): the backend lane can't be verified without it.

## 6. Settled by the planner

- ~~**The item master** lives in `core/inventory`.~~ **Changed by [ADR-0027](../../decisions/0027-item-master-in-master-data.md) (D33, 30 Nov 2026):** items and variants live in `core/master-data` (task MD-T01). Inventory keeps read-only copies (INV-T11).
- **Task files after D33 (30 Nov):**
  - master data: [MD-T00](../master-data/MD-T00-item-master-contract.md), [MD-T01](../master-data/MD-T01-item-tables.md), [MD-T01b](../master-data/MD-T01b-item-write-path-and-listener.md), [MD-T01c](../master-data/MD-T01c-variant-write-path-and-feed.md);
  - inventory: [INV-T03d](INV-T03d-nested-commands.md), [INV-T11](INV-T11-item-copies.md) (the item copies), [INV-T11b](INV-T11b-location.md), [INV-T12](INV-T12-stock-key.md), [INV-T12b](INV-T12b-balance.md).
  - In §3's table, INV-T11 and INV-T12 now mean these files.
- **The planner's answers to the round-2 questions (30 Nov):**
  - **Q-A.** Master data checks the base unit through an injected `isActiveUnit` port. A small REF-T01 adds `isActiveUnit(tx, unitId)` to `core/reference`'s `index.ts` before the host wiring.
  - **Q-C.** The inventory listener skips any tenant without inventory in its plan. The backfill covers switching inventory on. Both go in the host wiring task, HOST-T01.
  - **Q-D.** The feed needs a corporate caller with `master-data.item.view`. HOST-T01 sets who the backfill runs as.
  - **Q-E and Q-K.** If jscpd flags a copied helper, or knip flags a repository used only by specs, stop and tell the planner. Never add a baseline or ignore entry.
  - **Q-H.** Confirmed: a variant of an inactive item can't be created or activated.
  - **Planned later:**
    - HOST-T01: wire the listener, `isActiveUnit` and the feed;
    - REF-T01;
    - MD-T02: item reads, screens and import;
    - a command to create locations;
    - the check that `reference.unit_conversion.item_id` names a real item.
- **The backend chain after D33:**
  - INV-T03p (done) → INV-T03a → INV-T03d (a command inside a caller's transaction, D32);
  - MD-T01 → INV-T11 (copies and plumbing) → INV-T11b (location) → INV-T12 (stock key) → INV-T12b (balance) → INV-T04 spike → INV-T13 …
- **Packs.** No `packs/` folder or loader exists yet. INV-T08 creates `packs/industry/apparel` as data only (no code), and the host app reads it and passes the labels to the module through a port. If the tier rules don't allow that import, INV-T08 stops and asks.
- **Decimal strings in contracts.** `core/contracts` keeps its own decimal-string schema, as `reference.ts` does today, rather than importing one.
- **Shared hand-edited files** (`app.module.ts`, `permissions.ts`, the web route registry): tasks that edit them run alone, never in parallel worktrees.
- **Yards and cones** are an ordinary small task in `platform/quantity`, planned when a fabric screen needs them.
