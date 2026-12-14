# ADR-0029: Stock count with freeze: a count locks its places against movements until it is posted or cancelled

|           |                                                                                                                                                                                                                                                                               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Proposed, 14 Dec 2026.** Awaits the CTO office. The product owner has taken the recommended default for every question in "Decisions on open questions". Nothing here is built until the CTO office accepts it                                                              |
| Builds on | [ADR-0004](0004-inventory-core.md) (inventory core), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (checked IDs), [ADR-0028](0028-inventory-tracking-m2.md) (the posting path and its movement types) |
| Changes   | [inventory-design.md](../inventory-design.md) §6.16, §7, §8 and §9, as each decision says. The design is edited in the same change and merges only when this ADR is accepted. The M3 outline loses its count tasks ([inventory M3](../tasks/inventory-m3/README.md))          |
| Unblocks  | The stock count tasks CNT (#435 to #450)                                                                                                                                                                                                                                      |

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
- A count has at most `linesMax` (500) lines, refused with `count_scope_too_large`. Only stock keys with a balance at opening are counted (D6).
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

### D5. Lock protocol

**Amends** §8 (supporting rules) and §4.2 (cost).

Two sides meet on the rows of the places in scope. Locks are taken on `inventory.location` rows, always in `id` order.

**Opening a count (one transaction):**

1. Lock the scope's place rows with `FOR NO KEY UPDATE`, in `id` order (the named places and their active descendants, read first without a lock, then locked and re-read).
2. In a **separate, later statement**, read the balances of the keys in scope.
3. Insert the count, its places, items and lines, and commit.

**Every posting (inside the same transaction as the movement):**

1. Lock the place rows of its lines' stock keys with `FOR SHARE`, in `id` order. Virtual places are skipped.
2. In a later statement, read the freezing counts for those places. When there is one, read its item list.
3. Refuse with `stock_frozen_by_count`, or go on to append.

`FOR NO KEY UPDATE` conflicts with `FOR SHARE`, and two `FOR SHARE` locks do not conflict. At `READ COMMITTED` every statement sees what is committed when it starts. So there are only two outcomes:

- The movement locks first. The opening waits for it to commit and then reads balances that include it.
- The opening locks first. The movement waits for the opening to commit, then reads the count and is refused.

A movement can never commit between the snapshot read and the commit of the count. Count commands lock the count row first (`FOR UPDATE`), then act. A posting that ends up in a deadlock or a lock timeout is retried as §8 says.

- **No new raw SQL.** The builder expresses both lock modes (`.for('share')`, `.for('no key update')`; today only `.for('update')` is used). The installed Drizzle types list both (`LockStrength` in `pg-core`). If the row-level security policies refuse either, the task stops and goes to the CTO office as a `*.sql-escape.ts` change (rule 5). This was not run against a database for this ADR.
- **Cost per posting:** one lock statement on the places and one read of the freezing counts: two extra statements. A third read, of the item list, happens only when a freezing count covers the place. Every posting also writes a row lock on each place it touches; many postings on one place make multixacts. **This is not measured.** The CTO office weighs it against §4.2 (single-line posting p95 150 ms; a 500-line command p95 2 s; 200 movement lines/s). The M0 benchmark must be run with the guard on, before this is accepted in production.
- Opening waits for in-flight postings, within the 3 s lock timeout (§8), and refuses to open when it cannot lock.
- **Rejected:**
  - Reading the counts without locking: a posting that read before the opening committed would pass, and the snapshot (D6) would be stale. Posting the count would catch it, but only after people had counted against the wrong figure.
  - An advisory lock per place: raw SQL, and invisible to the place row's owner.
  - Locking the balance rows: a count can cover thousands of keys, and new keys can appear while it opens.

### D6. Snapshot

**Amends** §6.13 (balances) and §6.16.

- The expected quantity of a line is the on-hand quantity in base units when the count opens, stored on the count line. Reserved quantity is not subtracted: counting is of what is physically there.
- Posting the count checks that the on-hand of each key still equals the expected quantity. If not, it fails with a thrown `Error` naming the key, never a refusal: the freeze did not hold, which is a defect and not a user mistake.
- A counted quantity is a quantity with its unit (rule 3). The variance is counted minus expected, in base units.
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
- New errors, each with a refusal code: `stock_frozen_by_count`, `count_scope_overlap`, `count_scope_too_large`, `count_poster_is_counter`, and one for a place type that cannot be counted.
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
- In one transaction: mark the count `posted` first, then post one `adjustment` with the reason `count_variance` through `postSinkMovement`, with one signed line per non-zero variance (at most 500).
- The count is marked first so that the guard no longer sees a freezing count and lets its own adjustment pass. If the adjustment fails, the whole transaction rolls back and the count stays in `review`.
- The count stores the movement id. The `adjustment` type takes no source document, so the count is not one, and the adjustment is reversible like any other (Q9). A reversal of it is subject to the freeze of any later count.
- **Variance threshold approval is not in this phase.** M3-Q6 stays open: where the threshold lives (a decision table or a setting), and who approves above it. Until it is answered, every variance needs `approve` from someone who did not count.
- **Rejected:** a count as the adjustment's source document. It would make the adjustment unreversible (`post-reversal.ts` line 80) and change a core movement type.

### D10. Terms and tables

**Amends** §6.16 (the word) and §9 (`count_document`, `count_line`).

- The word is **stock count**. "Count document" is not used.
- Four tables replace `count_document` and `count_line`. Each has `tenant_id`, forced row-level security and the standard columns, and is in the two-tenant isolation suite (rule 1). Branch-owned; no deletes (rule 7).

| Table                  | Key columns                                                                               | Notes                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `stock_count`          | id, number, state, blind, version, opened by and at, reason, posted movement id           | Number from a platform numbering series. One row per count |
| `stock_count_location` | stock_count_id, location_id                                                               | The places in scope, as resolved at opening                |
| `stock_count_item`     | stock_count_id, item_id                                                                   | Empty when the count covers every item                     |
| `stock_count_line`     | stock_count_id, stock_key_id, expected_base, counted quantity and unit, counted by and at | Unique per count and key. At most 500 per count            |

- The freeze guard reads `stock_count_location` joined to `stock_count` where the state is `counting` or `review`. It needs an index on `(location_id)` and one on `state`.
- The migration for these tables is its own task and follows the contract (rule 7).

## Decisions on open questions

The product owner took the recommended default for each. The main alternative is listed.

| #   | Question                       | Default taken                                                               | Alternative rejected                                              |
| --- | ------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Q1  | A count without freeze         | Every count freezes (D1)                                                    | A `freeze` flag now: needs the as-of comparison                   |
| Q2  | What "a place" covers          | Named place and active `storage`, `staging`, `quality` places under it      | Every type: `adjustment` could not post to them                   |
| Q3  | Overlap of two counts          | Any shared place                                                            | Overlap by item list: the guard would choose between counts       |
| Q4  | No count mockup                | `INV-Movements` is the design: the `CC-0214` row and the ADJ-0091 card      | Draw an `INV-Count` mockup first; screen tasks would wait         |
| Q5  | Holds in a frozen scope        | Allocation and release still work                                           | Guard `allocate-stock.ts` as well                                 |
| Q6  | Found stock                    | Out of scope                                                                | Create keys while counting                                        |
| Q7  | Blind counting                 | Two reads: sheet without expected, review with it                           | Hide it on screen only                                            |
| Q8  | Separation of duties           | Poster did not count (`count_poster_is_counter`); threshold stays in M3-Q6  | Threshold approval now                                            |
| Q9  | Reversing a count's adjustment | Yes, as any adjustment                                                      | Count as source document, which makes it unreversible             |
| Q10 | Largest count                  | 500 lines, `count_scope_too_large`                                          | A set-based posting path (gap G2)                                 |
| Q11 | Envelopes and versions         | `commandEnvelope` on all five; `expectedVersion` on finish, post and cancel | Version on every command                                          |
| Q12 | Audit at open                  | One header row                                                              | An audit row for every snapshot line                              |
| Q13 | Edit the design with the ADR   | Same pull request, merged once accepted                                     | Edit after acceptance, as INV-M2-T01 did                          |
| Q14 | Demo data                      | `STO-B1` with `LBL-CARE-01`, no open count                                  | A seeded count on `STO-A1`: it would freeze the issue walkthrough |
| Q15 | Module filters                 | Out of scope; one issue each                                                | Map the error in this phase                                       |
| Q16 | Cancel reasons                 | Three neutral codes                                                         | Pack-defined reasons now                                          |
| Q17 | Item filter on open            | API only                                                                    | An item picker in the dialog                                      |
| Q18 | Place created after opening    | Not frozen                                                                  | Re-resolve the scope on every posting                             |
| Q19 | Frozen and short of stock      | `insufficient_stock` may come first                                         | Check the freeze before the balances                              |
| Q20 | Recount from review            | Not in this phase                                                           | Reopen `counting` from `review`                                   |

## Consequences

- **Design:** §6.16, §7, §8 and §9 are amended in the same change. The M3 outline's count tasks (INV-M3-T08, T21, T22, T23 and the count half of T29) are replaced by the CNT tasks (#435 to #450).
- **Schema:** four new tables (D10), each with forced row-level security and in the two-tenant suite.
- **Code:** one new function, `assertStockNotFrozen`, called from `storeMoveLedger` and `storeInboundLedger`. No posting file changes. **No new raw SQL.**
- **Performance:** every posting pays the cost in D5, whether or not a count is open. This is the main risk of the ADR.
- **Contracts:** five command contracts and the sheet and review reads, each approved in its own task. The error list grows by the codes in D7.
- **Operations:** a count left open freezes its places. The list of open counts should show the age of each, so a forgotten one is found. Cancelling frees the places at once.
- **Not in this phase:** cycle schedules, the threshold approval, handheld counting, found stock, recount.

## Alternatives considered

| Option                                                                  | Why not                                                                                                              |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Build the design as written: no freeze, compare as of the count instant | A variance would mix real loss with movements during the count; the ledger read as of an instant is new work as well |
| Freeze the whole branch                                                 | Stops all work to count one shelf                                                                                    |
| A `frozen` flag on each place row                                       | A second record of the freeze beside the count, and a stale flag after a crash. The count is the record              |
