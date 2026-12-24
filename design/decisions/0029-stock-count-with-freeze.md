# ADR-0029: Stock count with freeze: a count locks its places against movements until it is posted or cancelled

|           |                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 14 Dec 2026**: D1 to D10 as written (with the same-day amendment: count size as a pack setting, the lock cost moved from every posting to opening), and the recommended default for every question in "Decisions on open questions"; amended 24 Dec 2026 (D5 names the posting statements of #529; the lock order is unchanged) |
| Builds on | [ADR-0004](0004-inventory-core.md) (inventory core), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (checked IDs), [ADR-0028](0028-inventory-tracking-m2.md) (the posting path and its movement types)                                                                                               |
| Changes   | [inventory-design.md](../inventory-design.md) §6.16, §7, §8 and §9, as each decision says. The design is edited in the same change and merges only when this ADR is accepted. The M3 outline loses its count tasks ([inventory M3](../tasks/inventory-m3/README.md))                                                                                                        |
| Unblocks  | The stock count tasks CNT (#435 to #450)                                                                                                                                                                                                                                                                                                                                    |

## Context

The accepted design says "Counting does not freeze the location: counted quantities are compared to the balance as of the count instant" (§6.16). The M3 outline plans it that way: INV-M3-T22 takes the balance at the count instant as the current balance minus the ledger lines posted after it.

The product owner asked for a count that is opened with a freeze on. A person counting a shelf must not see the quantity change under their hands, and a variance must be a real difference, not a movement that happened during the count.

A freeze changes the posting path (§8), which is the critical path of the module. So it needs a decision of its own, before any contract or table is written (rule 7: a merged migration is never edited).

What the code does today, checked on `develop`:

- Every movement is appended in one of two functions in `core/inventory/application`: `storeMoveLedger` (`move-stock.ts`) and `storeInboundLedger` (`create-stock.ts`). Seven posting files call them: placement, status change, sink, production, reversal (`storeMoveLedger`), and receipt and opening balance (`storeInboundLedger`). A sink posting (scrap, issue, ship, adjustment) goes through `postSinkMovement` first.
- Both functions run after the balances are applied, in the same transaction. A refusal there rolls everything back.
- The `adjustment` movement type routes between the virtual `adjustment` place and `storage`, `quality` and `staging` only. It needs a reason, takes no source document, is reversible and carries signed quantities, so one command can hold both gains and losses.
- A reversal is refused when the original has a source document (`post-reversal.ts`, line 80).
- A command holds at most `inventoryCommandLimits.linesMax` lines (500).
- Locks today: `.for('update')` only. The application role has `UPDATE` on every table of the `inventory` schema.

## Decision

### D1. Every count freezes in this phase

**Amends** §6.16 ("Counting does not freeze the location").

- A stock count freezes its scope from the moment it opens until it is posted or cancelled.
- **Rejected:** counts without a freeze, compared with the balance as of the count instant (the INV-M3-T22 approach). It needs the ledger read as of an instant, and a count taken while stock moves is hard to explain to the person counting. A `freeze` flag (default true) can be added to the contract later without breaking it.

### D2. Scope

**Amends** §6.8 (locations) and §6.16.

- A stock count names one or more places. Its scope is those places and every **active** place under them by path, at the moment it opens. It may also name a list of items.
- Only `storage`, `staging` and `quality` places are counted: the types the `adjustment` movement may touch. A named place of another type is refused. `receiving` and `production` places are never counted.
- A count may not open when one of its places is already in the scope of another stock count that is `counting` or `review`. It is refused with `count_scope_overlap`, naming the count and the place.
- The scope is fixed at opening (Q18). A place created under a frozen place later is not frozen.
- **Count size is a setting, not the 500-line command limit.** A count may hold at most `stockCount.maxLines` lines, refused with `count_scope_too_large` (naming the line count and the limit). The default comes from the industry pack (5,000 for apparel). The code holds a ceiling of 5,000: a pack or a later company setting may lower it, never raise it, until the sheet and the review read in pages and the M0 benchmark has run with a larger count. There is no per-company setting store for inventory today, so a per-company value is a later task.
- The 500-line limit of one movement command (`inventoryCommandLimits.linesMax`, the §4.2 target of a 500-line posting in 2 s) is unchanged. It only bounds posting (D9), and posting carries the variances, not every counted line.
- Only stock keys with a balance at opening are counted (D6).
- **A whole warehouse.** Name the warehouse's top place. When its lines exceed the limit, open one count per zone: counts may not overlap, so together they cover and freeze the warehouse, and each zone is counted, reviewed and posted on its own. A stock take that groups zone counts under one header and one sign-off is a later phase.
- **Rejected:**
  - Overlap decided by item lists: two counts sharing a place and with different item lists could both open. The guard would then have to choose between counts. Any shared place is refused.
  - Counting stock found where no stock key exists: needs an inbound-shaped posting that creates keys. A later task.

### D3. What freezes

**Amends** §6.16 and §6.12 (allocation).

- A movement is refused when one of its lines has a from or a to stock key that sits on a frozen place, for an item in the count's item list (any item when the list is empty). It is refused while the count is `counting` or `review`, with the error `stock_frozen_by_count`, naming the count number, the place code and the item.
- This covers every movement type, reversals and receipts included.
- **Allocation and release are not movements.** They still work during a freeze (Q5). If a hold makes the count's loss larger than the unreserved stock, posting the count refuses with `insufficient_stock` (the posting takes only unreserved stock). The review marks the line, and the person in charge releases the hold first.
- **Rejected:** also refusing allocation. It would need a second guard in `allocate-stock.ts`, and a freeze that stops an order from being held for stock that is still there helps nobody.
- Follow-up outside this ADR (Q15): the purchasing and quality filters do not know the new error and show a generic one. One issue per module.

### D4. Where the check runs

**Amends** §8, step 6 (append).

- The check is `assertStockNotFrozen`, called inside `storeMoveLedger` and `storeInboundLedger`: the one point every movement passes.
- It runs after the balances (step 5) and before the movement header is inserted. A refusal rolls the transaction back. So `insufficient_stock` may be reported first when a frozen place is also short (Q19).
- **Rejected:**
  - A check in each of the seven posting files: a new posting type could forget it.
  - A database trigger on `movement_line`: it needs raw SQL (rule 5), and the error would carry no refusal code, so no screen could act on it.

### D5. Lock protocol: the cost falls on opening, never on posting

**Amends** §8 (supporting rules) and §4.2 (cost).

The freeze is a row, not a held lock. While people count, nothing is locked: a posting reads whether a freezing count covers its places and is refused. Locks are held only while the opening transaction runs (well under a second for a few hundred lines; to be measured for 5,000), to close the gap between "the count reads the balances" and "the freeze becomes visible". Everything is in PostgreSQL. **No Redis, Redlock or advisory lock:** a lock outside the database cannot commit or roll back with the posting, so it could not guarantee the snapshot.

What a posting already does (unchanged by this ADR): step 5 row-locks its balance rows in stock key order and then changes them. A posting that only adds stock does both in one upsert (`increaseBalances`). Any other posting locks first, with `lockOrCreateBalances` or the locking select `lockBalances`, checks its lines against the locked rows and writes one `UPDATE` (`changeBalances`); the steps are in `balance-changes.ts`. (Amended 24 Dec 2026, #529: the per-line `increaseBalance` and `decreaseBalanceUnreserved` are gone, and the lock order is the same.) A posting that creates a stock key inserts it first, and the foreign key `stock_key_location_fk` makes PostgreSQL take `FOR KEY SHARE` on the place row. Step 6 (D4) then appends.

**Opening a count (one short transaction):**

1. Resolve the scope's places without a lock, then lock those place rows `FOR UPDATE`, in id order. This conflicts only with a posting that is creating a new stock key on one of them (its foreign key check) and with edits to the place. Ordinary postings never lock place rows, so they do not wait.
2. Lock the scope's balance rows `FOR SHARE`, ordered by `stock_key_id` (then `stripe`). This waits for any posting that is changing one of them, and makes later ones wait until the opening commits.
3. In a later statement, read the balances of the keys in scope (READ COMMITTED: it sees every posting that finished while the opening waited).
4. Insert the count, its places, items and lines, and commit.

**Every posting (inside its own transaction, at step 6):** one read: is there a freezing count on the places of these lines, for these items? No lock and no row write. Refuse with `stock_frozen_by_count`, or append.

So a posting and an opening that meet on the same stock have only two outcomes:

- **The posting goes first.** The opening waits for it and its snapshot includes the movement.
- **The opening goes first.** The posting waits on its balance row (or the place row, for a new key) until the opening commits, then its step 6 read sees the count and it is refused.

A movement can never land between the snapshot and the freeze.

- **Lock order.** Postings lock balance rows in stock key order (`localeCompare` on lowercase UUID text, which sorts as PostgreSQL's `uuid` order because the dashes sit at the same places). The opening uses `ORDER BY stock_key_id, stripe`, the same order, and takes place rows before balance rows, as a posting that creates a key does. So an opening and a posting cannot deadlock. If a deadlock or lock timeout still happens, the command is refused and may be retried (§8, #420).
- **Keys with no balance row.** The protocol assumes a stock key always has a balance row once its first posting commits (both are written in that transaction). The finish check (D6) lists any key on a scope place without a snapshot line, so a broken assumption is reported, not hidden.
- **No new raw SQL.** `.for('update')` and `.for('share')` are both in the installed Drizzle (`LockStrength` in `pg-core`). If row-level security refuses either, the task stops and goes to the CTO office as a `*.sql-escape.ts` change (rule 5).
- **Cost per posting: one indexed read, no lock, no tuple write.** The read joins the lines' stock keys to `stock_count_location` through a **partial index over freezing rows only** (D10), with the item list folded into the same statement. With no count open, the usual case, it probes an empty index. No row lock on a place row means no multixacts on busy places. To be measured in the M0 benchmark with the guard on, against §4.2 (single-line posting p95 150 ms; a 500-line command p95 2 s; 200 movement lines/s).
- **Cost of opening.** Opening locks up to the count's size in balance rows for the length of its transaction. Postings on those rows wait that long. Within the 3 s `lock_timeout` and 15 s `statement_timeout`, an opening that cannot get its locks is refused cleanly and may be retried. Large counts are best opened at a quiet moment; the screen says so.
- **Rejected:**
  - Every posting taking `FOR SHARE` on its place rows (this ADR's first draft): an extra statement and a row lock written on every posting, and multixacts on busy places. It moved the cost onto the hot path.
  - Reading the counts without the opening's locks: a posting in flight while the count opens could commit after the snapshot. Posting the count would catch it, but only after people had counted against the wrong figure.
  - A lock outside PostgreSQL (Redis or Redlock): not atomic with the posting's commit, and a new piece of infrastructure.
  - An advisory lock per place: raw SQL, and invisible to the place row's owner.

### D6. Snapshot

**Amends** §6.13 (balances) and §6.16.

- The expected quantity of a line is the on-hand quantity in base units when the count opens, stored on the count line. Reserved quantity is not subtracted: counting is of what is physically there.
- Posting the count checks that the on-hand of each key still equals the expected quantity. If not, it fails with a thrown `Error` naming the key, never a refusal: the freeze did not hold, which is a defect and not a user mistake.
- A counted quantity is a quantity with its unit (rule 3). The variance is counted minus expected, in base units.
- **Finish check.** Finishing lists every stock key on a scope place that the snapshot would have taken (an item in the count's list, on-hand above zero) and that has no line in the count. Keys left at zero are ignored. Any such key is refused with `count_scope_changed`, naming the key and the place; the user cancels and opens a new count. It costs one read, once per count.
- **Rejected:** recomputing the expected quantity at posting from the ledger. It would hide a broken freeze instead of reporting it.

### D7. States, commands and permissions

**Amends** §7 (commands, errors) and §13 (separation of duties).

States: `counting`, then `review`, then `posted`; or `cancelled` from `counting` or `review`. No recount and no reopening from review (Q20): cancel and open a new count.

| Command       | Does                                                  | State change           | Permission                      |
| ------------- | ----------------------------------------------------- | ---------------------- | ------------------------------- |
| `OpenCount`   | Applies D2, takes the locks (D5), stores the snapshot | opens in `counting`    | `inventory.stock-count.save`    |
| `RecordCount` | Stores counted quantities on lines                    | none                   | `inventory.stock-count.edit`    |
| `FinishCount` | Ends counting                                         | `counting` to `review` | `inventory.stock-count.edit`    |
| `PostCount`   | Posts the variances (D9)                              | `review` to `posted`   | `inventory.stock-count.approve` |
| `CancelCount` | Ends the count with a reason                          | to `cancelled`         | `inventory.stock-count.cancel`  |

Reads need `inventory.stock-count.view`. `PostCount` replaces the old `PostCount` of §7; `Adjust` stays as it is.

- Every command uses the `commandEnvelope` fields (a `commandId` UUIDv7 and a business date). `FinishCount`, `PostCount` and `CancelCount` also carry `expectedVersion`. Recording raises the version, so finishing on a stale sheet conflicts (Q11).
- The same `commandId` and payload return the stored result; a different payload fails with `idempotency_conflict` (rule 11).
- The branch comes from the principal, never from the body. Each command returns at least one audited row. Opening audits one header row (number, state, blind, place count, line count); recording audits each line (Q12).
- New errors, each with a refusal code: `stock_frozen_by_count`, `count_scope_overlap`, `count_scope_too_large`, `count_poster_is_counter`, `count_scope_changed` (D6), and `count_place_not_countable` for a place type that cannot be counted.
- Cancel reasons are three neutral codes, `entered_in_error`, `recount_needed` and `scope_wrong` (Q16). A pack may define more later.
- **Rejected:** a single `count.save` key for every step. Whoever counts and whoever approves must be different permissions, or the separation in D9 has nothing to rest on.

### D8. Blind counting

**Amends** §6.16 ("A count document can be ad hoc, cycle (ABC frequency) or blind").

- A blind stock count never returns the expected quantity to the people counting. The count sheet (`view`) leaves it out; the review (`approve`) returns it. The server enforces this, and the contract schema refuses a sheet that carries it.
- Ad hoc and blind are in this phase. **Cycle counts** (ABC frequency) are not: ABC by value needs M4, and the schedule stays with M3-Q6.
- **Rejected:** hiding it only on the screen. A counter with the API could read it.

### D9. Posting

**Amends** §6.11 (`adjustment`), §6.16 and §13.

- **Separation of duties:** whoever posts must not have counted any line of the count. Refused with `count_poster_is_counter` (Q8).
- In one transaction: mark the count `posted` first, then post the variances as `adjustment` movements with the reason `count_variance` through `postSinkMovement`, one signed line per non-zero variance. Lines without a variance post nothing.
- **More than 500 variances** post as several adjustments of at most 500 lines each, in the same transaction, so the count is posted whole or not at all. A movement's command id is unique per tenant, so each batch's id is derived from the count's command id and the batch number (a name-based UUID). A retry with the same command id returns the stored result (rule 11) and never makes a second set. The count stores every movement id. A count with thousands of variances is the slow case of the M0 benchmark.
- The count is marked first so that the guard no longer sees a freezing count and lets its own adjustment pass. If the adjustment fails, the whole transaction rolls back and the count stays in `review`.
- The `adjustment` type takes no source document, so the count is not one, and the adjustment is reversible like any other (Q9). A reversal of it is subject to the freeze of any later count.
- **Variance threshold approval is not in this phase.** M3-Q6 stays open: where the threshold lives (a decision table or a setting), and who approves above it. Until it is answered, every variance needs `approve` from someone who did not count.
- **Rejected:** a count as the adjustment's source document. It would make the adjustment unreversible (`post-reversal.ts` line 80) and change a core movement type.

### D10. Terms and tables

**Amends** §6.16 (the word) and §9 (`count_document`, `count_line`).

- The word is **stock count**. "Count document" is not used.
- Four tables replace `count_document` and `count_line`. Each has `tenant_id`, forced row-level security and the standard columns, and is in the two-tenant isolation suite (rule 1). Branch-owned; no deletes (rule 7).

| Table                  | Key columns                                                                               | Notes                                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stock_count`          | id, number, state, blind, version, opened by and at, reason, posted movement ids          | Number from a platform numbering series. One row per count                                                                                              |
| `stock_count_location` | stock_count_id, location_id, freezing                                                     | The places in scope, as resolved at opening. `freezing` is true while the count is `counting` or `review`, and set false when it is posted or cancelled |
| `stock_count_item`     | stock_count_id, item_id                                                                   | Empty when the count covers every item                                                                                                                  |
| `stock_count_line`     | stock_count_id, stock_key_id, expected_base, counted quantity and unit, counted by and at | Unique per count and key. At most the count size (D2)                                                                                                   |

- The freeze guard reads `stock_count_location` through a partial index on `(tenant_id, location_id) WHERE freezing`, joined to `stock_count_item` for the item list, in one statement. The index holds only the places of open counts, so it is empty most of the time.
- The migration for these tables is its own task and follows the contract (rule 7).

## Decisions on open questions

The product owner took the recommended default for each, and on 14 Dec 2026 the CTO office accepted them. The main alternative is listed.

| #   | Question                       | Default taken                                                                                          | Alternative rejected                                              |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Q1  | A count without freeze         | Every count freezes (D1)                                                                               | A `freeze` flag now: needs the as-of comparison                   |
| Q2  | What "a place" covers          | Named place and active `storage`, `staging`, `quality` places under it                                 | Every type: `adjustment` could not post to them                   |
| Q3  | Overlap of two counts          | Any shared place                                                                                       | Overlap by item list: the guard would choose between counts       |
| Q4  | No count mockup                | `INV-Movements` is the design: the `CC-0214` row and the ADJ-0091 card                                 | Draw an `INV-Count` mockup first; screen tasks would wait         |
| Q5  | Holds in a frozen scope        | Allocation and release still work                                                                      | Guard `allocate-stock.ts` as well                                 |
| Q6  | Found stock                    | Out of scope                                                                                           | Create keys while counting                                        |
| Q7  | Blind counting                 | Two reads: sheet without expected, review with it                                                      | Hide it on screen only                                            |
| Q8  | Separation of duties           | Poster did not count (`count_poster_is_counter`); threshold stays in M3-Q6                             | Threshold approval now                                            |
| Q9  | Reversing a count's adjustment | Yes, as any adjustment                                                                                 | Count as source document, which makes it unreversible             |
| Q10 | Largest count                  | Count size from the pack (5,000 for apparel), ceiling 5,000; variances post in batches of 500 (D2, D9) | One fixed limit of 500 for the whole count                        |
| Q11 | Envelopes and versions         | `commandEnvelope` on all five; `expectedVersion` on finish, post and cancel                            | Version on every command                                          |
| Q12 | Audit at open                  | One header row                                                                                         | An audit row for every snapshot line                              |
| Q13 | Edit the design with the ADR   | Same pull request, merged once accepted                                                                | Edit after acceptance, as INV-M2-T01 did                          |
| Q14 | Demo data                      | `STO-B1` with `LBL-CARE-01`, no open count                                                             | A seeded count on `STO-A1`: it would freeze the issue walkthrough |
| Q15 | Module filters                 | Out of scope; one issue each                                                                           | Map the error in this phase                                       |
| Q16 | Cancel reasons                 | Three neutral codes                                                                                    | Pack-defined reasons now                                          |
| Q17 | Item filter on open            | API only                                                                                               | An item picker in the dialog                                      |
| Q18 | Place created after opening    | Not frozen                                                                                             | Re-resolve the scope on every posting                             |
| Q19 | Frozen and short of stock      | `insufficient_stock` may come first                                                                    | Check the freeze before the balances                              |
| Q20 | Recount from review            | Not in this phase                                                                                      | Reopen `counting` from `review`                                   |

## Consequences

- **Design:** §6.16, §7, §8 and §9 are amended in the same change. The M3 outline's count tasks (INV-M3-T08, T21, T22, T23 and the count half of T29) are replaced by the CNT tasks (#435 to #450).
- **Schema:** four new tables (D10), each with forced row-level security and in the two-tenant suite.
- **Code:** one new function, `assertStockNotFrozen`, called from `storeMoveLedger` and `storeInboundLedger`. No posting file changes. **No new raw SQL**, and no lock outside PostgreSQL.
- **Performance:** every posting pays one indexed read on an index that is usually empty, and takes no new lock. Opening a large count briefly holds its balance rows; postings on them wait for it. Both are measured in the M0 benchmark before production.
- **Packs:** the industry pack gains `stockCount.maxLines` (apparel: 5,000).
- **Contracts:** five command contracts and the sheet and review reads, each approved in its own task. The error list grows by the codes in D7.
- **Operations:** a count left open freezes its places. The list of open counts should show the age of each, so a forgotten one is found. Cancelling frees the places at once.
- **Not in this phase:** cycle schedules, the threshold approval, handheld counting, found stock, recount.

## Alternatives considered

| Option                                                                  | Why not                                                                                                              |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Build the design as written: no freeze, compare as of the count instant | A variance would mix real loss with movements during the count; the ledger read as of an instant is new work as well |
| Freeze the whole branch                                                 | Stops all work to count one shelf                                                                                    |
| A `frozen` flag on each place row                                       | A second record of the freeze beside the count, and a stale flag after a crash. The count is the record              |
