# INV-T36: A posting creates its stock keys in one fixed order

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (domain, infra, application, tests) |
| Goal | Two postings that need the same new stock keys never deadlock. Today each line creates its keys as it is prepared. Two commands whose lines name the same new keys in a different order each wait for the other's insert, and the database ends one of them with `40P01` |
| Contract | None new. No schema change and no raw SQL |
| Generator | None |
| Copy this | `application/move-stock.ts` `moveBalances` (collect the steps, sort them, then apply them: the same idea, for balances); `application/create-stock.ts` `assertInboundVariantsBelong` (one pass over every line before the write) |
| Depends on | The INV-T34 follow-up committed (same module, one implementer). Runs before INV-T32, which changes the same two application files |
| Size | Medium: about 170 lines of source. **Stop rule: past 320, stop and tell the planner** |

**How it was found.** The INV-T34 review on 3 Dec 2026. A throwaway test ran two receipts at once, each with the same two new items and the lines in the opposite order. In 10 of 12 rounds one receipt failed with `40P01` on `insert into "inventory"."stock_key"`. Nothing is corrupted: the loser rolls back, and a retry with the same `commandId` posts. But the user or the connector gets a database error after about a second, and connectors post many commands at once.

**Why it happens.** `internStockKey` inserts with `on conflict do nothing`. When another transaction has inserted the same key and has not committed, the insert waits for it. Command 1 has created key X and wants Y. Command 2 has created Y and wants X.

**Design decisions**
1. **One rule: a posting creates every stock key it needs in one pass, in a fixed order, after every line is checked.** Sorting the lines is not enough. An inbound line has two keys (to and from), and the from keys don't sort the way the to keys do.
2. **The order is the key's identity text.** New `stockKeyIdentityText(dimensions)` in `domain/stock-key.ts`: `JSON.stringify` of the twelve dimensions in a fixed order. Equal text means the same key. Compare texts by code unit (`<`), never with `localeCompare`: the order must not depend on a machine's locale.
3. **New `internStockKeysInOrder(tx, stamp, wanted)`** in `infra/stock-key-repository.ts`. It drops duplicates by identity text, sorts, calls the existing `internStockKey` for each, and returns the ids by identity text. The application imports only this function. `internStockKey` stays exported for the tests that seed keys.
4. **Lines are prepared without key ids first.**
   - `prepareInboundLineBody` returns the line with `fromDimensions` and `toDimensions`. The functions that call `internDestinationKey` return the line with `toDimensions`.
   - Each `post-*.ts` then calls `internStockKeysInOrder` **once**, with every key of the command, and fills in the ids. `post-production.ts` passes the keys of its consumed and produced lines in the same call.
   - `internInboundKeys` and `internDestinationKey` are removed.
5. **Nothing else changes:** results, line order, ledger rows, balances, refusals and their fields stay as they are. A refused command now creates no key before it is refused.
6. **No retry in `platform/write`.** A retry would hide the next ordering fault and cost a second each time it happened.

**Files:**
- Change `domain/stock-key.ts`, `infra/stock-key-repository.ts`, `application/create-stock.ts`, `application/move-stock.ts`, `application/post-receipt.ts`, `application/post-opening.ts`, `application/post-production.ts`, `application/post-placement.ts`, `application/post-status-change.ts`, `application/post-sink.ts`, `tests/stock-key.spec.ts`, `README.md` (glossary: "interning"; troubleshooting: the deadlock row names both orders, keys and balances) and `AGENTS.md` ("a posting creates its stock keys with one `internStockKeysInOrder` call, after every line is checked; never one line at a time").
- Create `tests/integration/key-creation-order.integration.spec.ts`.
- Don't touch `core/contracts`, `infra/schema.ts`, migrations, `infra/posting.sql-escape.ts`, `platform/` or `ui/`.

**Acceptance criteria and tests** (`INV-T36 TC<n>`, integration unless marked)
- **AC1** *Given* two postings at once that need the same new stock keys in a different line order, *when* both run, *then* both post.
  - **TC1** Two receipts, each with the same two new items into one place, lines in the opposite order. 12 rounds, with new items each round. Every command posts. **Write this first and see it fail with `40P01`. If it doesn't fail, stop and tell the planner.**
  - **TC2** Two transfers that create the same two new destination keys in the opposite line order. Each item has stock in two places; one transfer moves from the first place and the other from the second, both into a third. 12 rounds. Every command posts.
  - **TC3** A receipt and an opening balance, each with the same two new items into one place, lines in the opposite order. 12 rounds. Every command posts.
  - In each test, assert that the two commands' lines for one item end on the same stock key. Otherwise the test can pass because the commands never met.
  - A rejected command fails the test with its own error; the cause names `40P01`.
- **AC2** *Given* a posting, *when* it creates keys, *then* each key is created once.
  - **TC4** (unit) `stockKeyIdentityText`: equal dimensions give equal text; changing any one dimension changes it; `null` and `''` differ.
  - **TC5** `internStockKeysInOrder` with the same dimensions twice creates one key and returns one id. With keys that already exist, it creates none.
- **AC3** *Given* any M1 posting, *when* it runs, *then* its result and its rows are as before.
  - **TC6** Every existing spec passes unchanged, both simulation files included. A two-line receipt whose lines are not in identity order returns its lines in command order.
- **AC4** Checks.
  - **TC7** (manual) The checks in README §3. Record the run time of the new spec.

**Out of scope:**
- fewer queries per line (product scope, gap G2): this task keeps one find and one insert per key;
- a retry on deadlock in `platform/write`;
- the `^\d{5}$` pattern in `tests/integration/postgres-expect.ts` and in `platform/testing`: its own task;
- events (INV-T32).

## Review follow-up, 3 Dec 2026 (planner, after the first commit)

The first commit is accepted as the fix. The planner ran the new spec against the old posting code (`application/` as it was before this task): TC1, TC2 and TC3 each failed with `40P01`, and TC5 passed. So the tests catch the fault. One follow-up commit closes four points, all small.

1. **TC6's order check is missing.** AC3 says a posting returns its lines in command order when that differs from identity order. Nothing asserts it: TC1 and TC2 compare keys through a map.
   - In TC1, assert each result's `lines` name the items in the order its command sent them. The second receipt sends the second item first.
   - In TC2, assert each result's `lines` name the from keys in command order.
2. **An unused field.** No caller sets `MoveLineDraft.quantityField`: production has its own draft, and the reversal builds `PreparedMove` itself. Remove the field and the conditional spread in `finishMoveLines` (R13). `PreparedMove.quantityField` stays.
3. **Reuse.** The spec's `ownKey` repeats `availableOwnKey` in `tests/integration/stock-seed.ts`. Use that one (R10).
4. **One helper for a settled command.** `fulfilledReceive`, `fulfilledTransfer`, `fulfilledOpening`, `requireReceivePair`, `requireTransferPair` and `requireMixedPair` do one job. Replace them with one generic function that takes a settled outcome (or `undefined`) and returns its `data`, or throws the rejection's own reason (R5, R10). A rejected command must still fail the test with its own error.

**Files:** `tests/integration/key-creation-order.integration.spec.ts` and `application/move-stock.ts` only.

**Size:** the commit removes more than it adds. **Stop if it adds more than 40 lines** (added lines, not net) and tell the planner.

**Checks:** the list in README §3. Don't run the spec against the old posting code: the planner repeats that run on the follow-up commit.

**Seen and left as they are:**
- The README has two deadlock rows, one for balances and one for keys. Together they name both orders.
- Balance steps are still sorted by key id with `localeCompare` (six places in `application/`), while the new key order compares by code unit. Every instance of one deployment runs in one locale, so two postings still agree on the order. The loops are rewritten by set-based posting (product scope, gap G2); change the comparison there.

## Follow-up reviewed, 3 Dec 2026 (planner, after the follow-up commit)

The follow-up commit is accepted. INV-T36 is done.

- **The commit:** the two files named, 34 lines added and 80 removed. TC1 and TC2 now assert that each result's `lines` are in command order. The two commands of a pair send their lines in opposite orders, so one of them is always against identity order, and a posting that returned sorted lines would fail.
- **The tests still catch the fault.** With `application/` as it was before this task, TC1, TC2 and TC3 each fail with `40P01`, and TC5 passes.
- **The planner's rerun on the follow-up commit, without the cache:** lint, typecheck, unit 79 of 79, a clean build, baselines, knip-jscpd, and the whole integration target 143 of 143 in 6 m 4 s. No `40P01`.
- **Checked: the order can't depend on letter case.** The contracts accept an id in upper case and keep it as sent. Every id in a key's identity comes from a row the posting has read (item, place, source key), and a variant that isn't found is refused. M2 must keep to this when callers name lots and handling units ([M2 README §5a](../inventory-m2/README.md)).
- **Left as it is:** `postedOf` names the three commands' result types in its constraint. A constraint on `{ data }` alone would be shorter.
