# INV-T08: The apparel pack's stock states, and the pack check

| Field | Value |
| --- | --- |
| Area | `packs/industry/apparel/` (new: `pack.json`, `CHANGELOG.md`, `inventory/stock-states.json`, `i18n/en.json`, `project.json`); `core/inventory/domain/` (the topic schema and the module's topic list, exported through its barrels); `tools/packs/` (new: the check script and its spec); `eslint.config.mjs` (one `tier:pack` constraint); the root `package.json` (one `packs:check` script) |
| Goal | The first pack, under [ADR-0024](../../decisions/0024-pack-format-and-loading.md): the apparel edition's stock states (the design's words) as data, mapped onto the core model ([warehouse-ui §3.2](../warehouse-ui/README.md#32-stock-states-decision-d8-approved-25-nov-the-mapping-below), D8), and a check that fails CI on a bad pack |
| Contract | INV-T07's `stockStateRulesSchema` (`core/inventory`); INV-T02's `stockStateTones` and `stockStatuses` (`core/contracts`). Don't change either |
| Generator | None. The pack's `project.json` is hand-written (a pack is data: no targets but the check) |
| Copy this | `core/inventory/domain/stock-state.ts` and its spec for the schema style; `tools/readability/check-baselines.mjs` for a check script that CI runs |
| Depends on | INV-T07, ADR-0024 (both on `main`) |
| Size | Small to medium. About 300 lines including tests and data |

## Do

1. **The topic schema in `core/inventory`:** `stockStatesPackSchema` for the topic `stock-states`: `{ labels: [{ key, messageKey, tone, order }], rules }`, with `rules` = INV-T07's `stockStateRulesSchema`, `tone` one of `stockStateTones`, `order` an integer ≥ 0, `messageKey` a dotted key. Every rule's `stateKey` must have a label, and label keys are unique: reject otherwise, naming the key. Export it with the module's topic list, `inventoryPackTopics` (`{ 'stock-states': stockStatesPackSchema }`), from `core/inventory`'s public `index.ts`.
2. **The pack:** `packs/industry/apparel/pack.json` (`id: "apparel"`, `kind: "industry"`, `version: "0.1.0"`, a one-line description), `CHANGELOG.md`, and `inventory/stock-states.json` with these states and rules, first match wins:

   | Order | State key | Rule | Tone |
   | --- | --- | --- | --- |
   | 1 | `received` | location type `receiving` | `blue` |
   | 2 | `qc_pending` | status `quality_hold`, reason `awaiting_qc` | `amber` |
   | 3 | `qc_hold` | status `quality_hold` | `orange` |
   | 4 | `rejected` | status `damaged`; or status `blocked` with reason `rejected` | `rose` |
   | 5 | `quarantine` | location type `quality`; or status `blocked` | `violet` |
   | 6 | `available` | status `available` | `teal` |

   (One rule per line of the "Rule" column; "or" means two rules for the same state.) The words go in `i18n/en.json` under `pack.apparel.stockState.<key>`: Received, QC pending, QC hold, Rejected, Quarantine, Available.
3. **`project.json`** for the pack: name `pack-apparel`, tags `tier:pack` and `runtime:universal`, no build or test target.
4. **The tier rule** in `eslint.config.mjs`: a `tier:pack` constraint that may depend on nothing, and `tier:pack` added to `product:loomtiq`'s allowed list. Platform and core already can't import it (their lists don't name it). Nothing imports the pack yet.
5. **`tools/packs/check-packs.mjs`**, run by `pnpm packs:check`: for each `packs/*/*/pack.json`, validate it; for each `<module>/<topic>.json`, find the module's topic list (inventory's for now, from its built or source entry, whichever `tools/readability` scripts do for similar imports) and validate the file with the topic's schema; check every `messageKey` exists in the pack's `i18n/en.json`; fail on an unknown module, an unknown topic, a file that isn't JSON, or an unused message key. Print each problem with the file and the key. A spec beside it covers the failures with small fixture packs in a temporary folder.

## Acceptance criteria and checks

Name each test after its case (`INV-T08 TC1`) and the behaviour.

- **AC1** The apparel pack is valid and means what D8 says.
  - **TC1** `pnpm packs:check` passes on the repository.
  - **TC2** (spec in `core/inventory`) Loading the apparel stock states and classifying with them: a line in a `receiving` location is `received`; `quality_hold` with `awaiting_qc` is `qc_pending`, with another reason `qc_hold`; `damaged` is `rejected`; `blocked` with `rejected` is `rejected`, without it `quarantine`; `available` in `storage` is `available`. (The spec reads the JSON file as test data; it is the only place core code touches the pack, and only in a test.)
- **AC2** A bad pack fails, naming the problem.
  - **TC3** (check spec) A rule whose `stateKey` has no label; a duplicate label key; an unknown tone; a topic no module declares; a message key missing from `i18n/en.json`; an unused message key; a `pack.json` without `version`: each fails, naming the file and key.
- **AC3** The tiers hold.
  - **TC4** A scratch file in a `core` project that imports the pack fails lint with the tier message (delete it after).
- **AC4** Core stays neutral: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|qc_pending|qc_hold|quarantine" -- core/inventory ':!core/inventory/tests'` prints nothing (the TC2 spec names the pack's keys).
- **AC5** `core-inventory` lint, typecheck and test; the check spec; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`; `pnpm licenses:check` (no new dependency is expected).

## Out of scope

Loading the pack in the host app and passing labels to the module through a port, and resolving message keys to words in the web app: those come with the read API (INV-T16, T18) and the web pages (INV-T19). The CI workflow step for `packs:check` (the planner adds it to `.github/workflows/ci.yml` with the next CI change). Paints. Other topics (reason codes, handling-unit types).
