# INV-T26: Production report: consumption and output in one movement

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A production system reports one step of work: the material it consumed from WIP and what it made, posted together in one transaction, against its job or cut-order number |
| Contract | INV-T21 merged: `productionReportCommandSchema`, `productionResultSchema` |
| Generator | None. No schema change |
| Copy this | `application/post-sink.ts` (INV-T24) for the consumption lines; `application/post-opening.ts` (INV-T25) for the output lines, which create keys |
| Depends on | INV-T25 |
| Size | Medium: about 320 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **One movement** of type `production`, with the source document required. The lines are numbered consumed first, then produced, and each kind keeps its command order.
2. **Consumption lines:** existing key at a `production` location → the branch's `consumption` virtual location. It's the sink shape, so reuse INV-T24's functions; don't copy them.
3. **Output lines:** the branch's `production_output` virtual location → a new or existing key for the produced item at the given location and status. It's the source shape, so reuse INV-T25's functions.
4. **No genealogy** (M2). Which consumed lines made which output is not recorded. The shared source document links them for now. Say so in the README.
5. **No ratio check.** Inventory doesn't know the bill of materials. It records what the floor reports, and checks units, balances and routes only.
6. **Result:** `productionResultSchema`. The produced entries carry `toStockKeyId`, so the floor can issue or consume the output at the next step.

**Files:** create `application/post-production.ts`, `application/production-report.ts` and `tests/integration/production-report.integration.spec.ts`. Change `index.ts`, `README.md` (glossary: production report, consumption, output; a note that genealogy arrives in M2) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-T26 TC<n>`, integration; WIP stock is set up with INV-T23's issue to production)
- **TC1** Consuming 12.5 m of fabric and 40 pcs of labels from the cutting floor and producing 40 pcs of cut panels to the sewing floor gives:
  - one movement with three lines;
  - WIP fabric and labels reduced;
  - a new key for the panels at the sewing floor;
  - the cut-order number on the movement.
- **TC2** A report with only output (an opening WIP step) or only consumption (a failed batch, with the output reported later) posts.
- **TC3** Consuming from a storage location (not `production`) is `route_not_allowed`. Consuming more than the WIP balance is `insufficient_stock` naming `consumed.<n>.quantity`, and nothing is stored, not even the output.
- **TC4** Output to `quality_hold` at a quality location works, so finished goods can wait for inspection.
- **TC5** The branch test and the replay test ([README §3](README.md#3-rules-for-every-task)). The replay returns the same produced key ids.
- **TC6** (manual) The checks in README §3.

**Out of scope:** genealogy, lots and bundles (M2), backflush from a bill of materials, yields and scrap rates, HTTP.
