# INV-T07: The stock-state classifier

| Field | Value |
| --- | --- |
| Area | `core/inventory/domain/` (new files beside `name.ts`), its export through the module's barrels as G01 leaves them, `core/inventory/tests/` (new spec) |
| Goal | One pure function that tells which state a stock line is in, `(location type, status, status reason) → stateKey`, from an ordered list of rules that a pack supplies. The screens' state chips and the stock summary use it; the backend read API (INV-T16) calls it |
| Contract | `stockStatuses` and `StockLine` in `core/contracts/src/inventory-read.ts` (INV-T02). `stateKey` there is a string: a key from the pack. Don't change the contract |
| Generator | None |
| Copy this | A small pure domain file with its spec in `core/org` (for example `core/org/domain/` and `core/org/tests/*.spec.ts`); zod schemas with named limits and messages as in `core/contracts/src/branch.ts` |
| Depends on | INV-T02 (on `main`), D13 (status reason in the stock key), G01 (it changes `core/inventory`'s barrels; start after it is merged) |
| Size | Small. About 150 lines including tests |

## Why rules, not code

The design shows states such as received, QC pending, QC hold, quarantine, rejected and available. loomtiq's core model has four statuses, location types and a status reason instead ([warehouse-ui §3.2](../warehouse-ui/README.md#32-stock-states-decision-d8-approved-25-nov-the-mapping-below), D8). Which combination is which state differs by industry and client, so it is data: the apparel pack (INV-T08) supplies the rules and the labels. Core code holds no state words (rule 8).

## Do

1. **The rule shape,** a zod schema the pack is validated with (exported for INV-T08's loader):
   - `stockStateRuleSchema`: `stateKey` (a key: lowercase letters, digits and `_`, 1–40 characters), and an optional match on each of `locationTypes` (non-empty list), `statuses` (non-empty list of `stockStatuses`) and `statusReasons` (non-empty list of reason codes). A rule with no match at all matches everything.
   - `stockStateRulesSchema`: a non-empty list of rules. A rule after a match-everything rule can never match: reject that list with a message naming the rule's position.
   - Location types are the ones in [inventory design §6.8](../../inventory-design.md#68-locations): if `core/inventory` or `core/contracts` already lists them, reuse that list (R10); otherwise add one constant list in the domain, named for what it holds.
2. **The function:** `classifyStockState(rules, { locationType, status, statusReason })` returns the `stateKey` of the **first** rule whose every given match contains the line's value. A line no rule matches gets `unclassifiedStateKey` (a named constant, `'unclassified'`). A `statusReason` of `null` matches only a rule without `statusReasons`.
3. Pure: no I/O, no Nest, no Drizzle, no clock, no imports outside `core/inventory/domain`, `@loomtiq/contracts` and `zod`.

## Acceptance criteria and checks

Name each test after its case (`INV-T07 TC1`), and the test after the behaviour, in domain words. Use neutral sample keys (`available`, `held_for_check`, `on_hold`, `blocked`), never the design's apparel words.

- **AC1** First match wins.
  - **TC1** With rules [status `quality_hold` + reason `awaiting_check` → `held_for_check`; status `quality_hold` → `on_hold`; status `available` → `available`], a `quality_hold` line with reason `awaiting_check` is `held_for_check`, and with another reason, or none, is `on_hold`.
  - **TC2** A rule on location type `receiving` placed first wins over a status rule for the same line.
- **AC2** Nothing is silently guessed.
  - **TC3** A line no rule matches is `unclassified`.
  - **TC4** A `null` reason doesn't match a rule that lists reasons.
- **AC3** A pack's rules are checked when loaded.
  - **TC5** An empty rule list, an empty `statuses` list, an unknown status, an unknown location type, and a bad `stateKey` are each rejected with a message naming the field.
  - **TC6** A rule after a match-everything rule is rejected, naming its position.
- **AC4** Core stays neutral.
  - **TC7** `git grep -n -i -E "apparel|fabric|roll|shade|qc|quarantine|rejected|received" -- core/inventory/domain` prints nothing.
- **AC5** `core-inventory` lint, typecheck and test pass; `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` pass.

## Out of scope

The pack and its loader (INV-T08). Calling the classifier from the read API (INV-T16) or the memory API (INV-T09's sample data keeps its own state keys). Allocated and issued, which are not states (warehouse-ui §3.2).
