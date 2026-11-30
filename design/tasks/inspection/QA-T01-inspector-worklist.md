# QA-T01: The inspector worklist, against an in-memory API (and the `core/quality` module)

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when UI-T01 and QA-T00 are merged.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: the **inspector worklist** is the queue of **inspection requests** by state: requested, ready, in progress, awaiting decision. A request with **no standard** (needs_standard) is shown, never hidden. A request is overdue when its due date has passed (the server says so).

| Field | Value |
| --- | --- |
| Module | `core/quality` (new, from the generator), `core/quality/ui/`. Allowed paths outside: the `quality.*` block in `platform/ui/src/i18n/en.ts`, `products/loomtiq/apps/web/src/modules/quality/inspector-worklist.spec.tsx` (new), the alias lines the generator writes in `tsconfig.base.json` |
| Goal | An inspector sees the requests waiting for inspection or a decision, filters them, and opens one. Built against the contract and an in-memory API |
| Contract | QA-T00, merged: `WorklistQuery`, `WorklistRow`, `WorklistPage`, `inspectionRequestStates`, `inspectionKinds`. Don't change it |
| Generator | `pnpm exec nx g @loomtiq/module --tier=core --name=quality --dry-run` first; list every file it would write; then run it for real. If Nx can't find `@loomtiq/module`, try `@loomtiq/workspace-plugin:module` and say which worked |
| Copy this | `core/inventory/ui/` (port, memory API, sample, explorer, filters, table, chip) and its web spec; PUR-T01's files if already merged. Paging, loading and quantity helpers come from `@loomtiq/ui/form` (UI-T01); don't copy them |
| Depends on | UI-T01, QA-T00 (both on `main`) |
| Size | Medium: about 450 lines including tests. **Stop rule: over 500 lines (not counting generated files), stop and tell the planner.** |

Read `platform/ui/DESIGN.md` and `core/quality/AGENTS.md` first.

## What the screen does

**Deviation from the approved screen design (flagged, Q16):** the design draws a kanban board. DESIGN.md has no board part, so v1 is a table with **state tabs and counts** (like the stock explorer), which reuses the kit. The board layout is a later task.

- **State tabs:** one per state of the contract's list, with its count from `countsByState`. Choosing a tab asks the API from the first page.
- **Filters:** search (item code or name, lot code), kind, "due by" date. Each change asks again from the first page.
- **Table:** request number (a button), kind, item, supplier, lot (code and quantity), due date, priority chip, "Overdue" chip, "Concession asked" chip, standard (name and version) or a dash, inspector or a dash. A request with the state `needs_standard` shows a warning chip "No standard" (a word, not only a colour).
- **Paging:** cursor with Load more, as the stock explorer.
- **Row action:** the number calls the prop `onOpenRequest(row)`. Starting an inspection and the capture screens are later tasks.
- **States:** loading, empty ("No inspection requests match."), failed with Retry.

## Files

| File | What |
| --- | --- |
| `core/quality/ui/quality-read-api.ts` | Port: `interface QualityReadApi { worklist(query: WorklistQuery): Promise<WorklistPage> }` |
| `core/quality/ui/memory-quality-read-api.ts` | `MemoryQualityReadApi`: sample rows, filters, counts per state, cursor paging through `memoryPage` |
| `core/quality/ui/quality-sample.ts` | About 55 requests over 3 suppliers, all seven states, a few overdue, a few with a concession asked, a few with no standard |
| `core/quality/ui/inspector-worklist.tsx` (+ tabs, filters, table files) | `InspectorWorklist({ api, onOpenRequest })` |
| `core/quality/ui/index.ts` | Exports `InspectorWorklist`, its props type, `QualityReadApi`, `MemoryQualityReadApi` |
| `core/quality/README.md` | Short glossary: inspection request, standard, characteristic, sampling plan, sample unit, verdict, disposition, concession. One troubleshooting row |
| `platform/ui/src/i18n/en.ts` | One `quality.*` block, at the end of the message object (after the `purchasing.*` block if PUR-T01 has merged). Check `catalog.spec.ts` first |
| `products/loomtiq/apps/web/src/modules/quality/inspector-worklist.spec.tsx` | The tests. Don't touch `registry.ts`, `routes.tsx` or other web files |

### Sample data (neutral)

Items "Steel bolt M8", "Cleaning solvent", "Cardboard carton". Units `PCS`, `KGM`, `LTR`. Unit types `drum`, `box`, `pallet`. Suppliers `SUP-001 First Supplier` and so on. No industry word.

## Acceptance criteria and checks

Name tests `QA-T01 TC<n>`.

- **AC1** The generator made the module.
  - **TC1** (manual) `core/quality` and `core/quality/ui` exist with the tags of `core/inventory`; no generated file was edited by hand; the dry-run list is in the report.
- **AC2** Requests can be found.
  - **TC2** (spec) The first page shows 50 rows, Load more shows the rest, then it disappears. Tab counts equal the number of rows each state has in the sample.
  - **TC3** (spec) Choosing the Ready tab shows only ready requests; typing a search with no match shows "No inspection requests match.".
- **AC3** Values are honest.
  - **TC4** (spec) A `needs_standard` row shows "No standard" and a dash for the standard; an overdue row shows "Overdue"; a row with no supplier and no inspector shows dashes; a lot quantity `"12.500"` `KGM` shows `12.500 KGM`.
- **AC4** Opening.
  - **TC5** (spec) Activating a request number calls `onOpenRequest` once with that row.
- **AC5** Failures are visible.
  - **TC6** (spec) An API whose `worklist()` throws shows the error state with Retry.
- **AC6** Accessible.
  - **TC7** (spec) `axe.run` finds no violations in the light and dark scheme.
- **AC7** Neutral: the quality word check prints nothing: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/quality`.
- **AC8** Checks (light): `nx run core-quality:lint`, `:typecheck`; delete `core/quality/dist` then `nx run core-quality:build --skip-nx-cache`; `pnpm exec nx run loomtiq-web:typecheck`; in `platform/ui` `pnpm exec vitest run src/i18n/catalog.spec.ts`; in `products/loomtiq/apps/web` `pnpm exec vitest run src/modules/quality/inspector-worklist.spec.tsx` (only this file; no web build, nothing registers the screen); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` once at the end.

## Out of scope

Stories (Q13). The kanban layout. "Request material" (create on screen) and import. Starting an inspection and the capture screens. The standards screen. The scorecard. HTTP client, endpoints, web registration. Assigning an inspector. Test-type tabs. Any change to the contract.

=====
