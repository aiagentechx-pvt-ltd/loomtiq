# SP-T01: The default shell is the design's shell (layout G, teal chrome)

Drafted by the planner's assistant (4 Dec 2026). **Status: ready.** The owner accepted the change on 4 Dec 2026: [ADR-0015, "Amendment, 4 Dec 2026"](../../decisions/0015-shell-layout-config.md). No contract change, so nothing to wait for.

Plain words: the **default layout** is the frame a browser gets when nothing is stored yet. Today it is layout C (a tree of every module in a grey side menu) under a light header. Every mockup in `design/screens/` draws layout G instead: a narrow teal icon rail whose module panels fly out, under a teal top bar. This task makes G the default. Nothing else about the frame changes.

| Field | Value |
| --- | --- |
| Module | `platform/ui` (`src/shell/layout/`). Allowed paths outside it: `platform/ui/DESIGN.md`, and `products/loomtiq/apps/web/src/App.spec.tsx` (only where a test assumes the old tree) |
| Goal | A person who opens loomtiq for the first time sees the shell in the mockups. A person who already has a saved layout sees exactly what they saw before |
| Contract | None. The decision is the ADR amendment. `defaultLayout` changes in exactly four fields (table below) |
| Generator | None |
| Copy this | The existing tests next to each line you change (`config.spec.ts`, `storage.spec.ts`). Change them in place; don't add a second copy |
| Depends on | Nothing. T02 (rail and fly-out) is merged |
| Size | Small: about 150 changed lines, most of them in specs. **Stop rule: if the diff passes 250 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9); this task touches the kit itself, so the rule means: no new `antd` import anywhere.

## The four fields

In `defaultLayout` (`platform/ui/src/shell/layout/config.ts`, line 61):

| Field | Was | Now |
| --- | --- | --- |
| `nav` | `'C'` | `'G'` |
| `rail` | `'labels'` | `'icons'` |
| `topColour` | `'cloud'` | `'teal'` |
| `railColour` | `'stone'` | `'teal'` |

Density (`compact`), theme (`light`), `tabs` (`true`), `statusBar` (`true`) and every other field stay. The doc comment above `defaultLayout` ("every module and screen as a tree...") describes layout C; rewrite it to describe G.

## What else must change, and why

1. **The `default` preset.** The preset list in `config.ts` has a preset named `default` whose patch holds the same four old values. The test "starts on the Default preset" (`config.spec.ts:164`) requires `activePreset(defaultLayout)` to be `'default'`. Change that preset's four fields too, so a fresh user sees the Default preset ticked and "Default" in the preset list gives the new frame. **Decided by the planner (4 Dec): the preset changes together with `defaultLayout`.** The planner adds a line to the ADR amendment; do not edit the ADR. Check `available-presets.ts`: a preset is offered only when its layout's parts are registered. `fly-side` is a lazy part (`parts/index.ts`), so confirm the `default` preset is still in the list.
2. **`storedBase` in `storage.ts` (line 20).** It spreads `defaultLayout` and overrides only `nav`, `tabs`, `topColour`, `railColour` and `siderWidth`. A stored layout that lacks `rail` (a v3 layout, or a partial v4 one) would now load `icons` instead of `labels`. Pin the old values in `storedBase`, including `rail: 'labels'` (the other three changed fields, `nav`, `topColour` and `railColour`, it already overrides). Planner decided (4 Dec). This is what keeps "a stored layout is unchanged" true.
3. **`DESIGN.md`.** Line 160 says "The default layout is still layout A... board's default (layout L)". Both are wrong. Replace it with one sentence: the default is layout G with the teal chrome (ADR-0015, amendment of 4 Dec 2026). Line 16 also says "The default frame (ADR-0015) is a Cloud header over a Stone side menu"; fix it the same way. Keep the rest of those lines.
4. **Specs and stories that assert the old default.** Find them yourself with `git grep -n -E "defaultLayout|'C'|'cloud'|'stone'" -- platform/ui/src products/loomtiq/apps/web/src`, and check these, which are the ones known at drafting time:
   - `config.spec.ts` lines 89-97 (the `default` preset values), 137-138 (`nav` is C, rail colour stone), 145 (top colour cloud), 164-166 (the Default preset test; its title names a Stone menu and a Cloud header);
   - `storage.spec.ts:170` (`expect(defaultLayout.nav).toBe('C')`);
   - `shell.spec.tsx:85-110` ("lists every module as a tree in a Stone side menu, under a Cloud header, with tabs"): rewrite it to describe G: the `Modules` rail is present, there is no `Screens` tree, the header's `--lq-chrome-bg` is `chromeSet('teal', 'light').bg`, the rail's is the same, and the open-screens bar is still there;
   - `layout/screen/layout-screen.spec.tsx:211` (the preview's accessible name names the Tree layout, Cloud and Stone: read the catalogue keys `shell.layout.nav.G` and the colour keys for the new words);
   - `nav-layouts.spec.tsx:65` (a row whose parts are missing resolves to the default row): check it still passes, because the default row is now G and needs `fly-side` and a shown rail;
   - `platform/ui/src/stories/AppShell.stories.tsx`: stories with no `shellLayout` parameter now render G. Look at the default story and the `PresetDefault` story once in Storybook; change a story only if it names the old frame in its title or comment;
   - `products/loomtiq/apps/web/src/App.spec.tsx`: tests with no stored layout get the new default. `goToOrganisation` (line 1634) clicks a `menuitem` named "Master data" in the tree; that does not exist in G. Either reach the screen through G's fly-out, or seed `LAYOUT_STORAGE_KEY` with `nav: 'C'` for that test. Pick the smaller edit. Line 1959 (`railNames`, the `Modules` navigation) and its comment "The default frame has no rail" need the same look.
5. **ADR-0018 decision 5.** `nav-layouts.spec.tsx` ("keeps layout ids inside the table", line 447) scans `platform/ui/src` for `/['"][A-L]['"]/` outside `nav-layouts.ts`, `config.ts` and `storage.ts`. `'G'` stays inside `config.ts`. Don't write a quoted single capital letter anywhere else in non-spec, non-story code. Run that one test.

## Acceptance criteria and checks

Name each test after its case (`SP-T01 TC1`).

- **AC1** A fresh browser gets the design's shell.
  - **TC1** (spec) With empty storage, `loadLayout()` returns `nav: 'G'`, `rail: 'icons'`, `topColour: 'teal'`, `railColour: 'teal'`, and every other field as before (`tabs: true`, `statusBar: true`, `density: 'compact'`, `theme: 'light'`).
  - **TC2** (spec) Rendering `AppShell` inside a `LayoutProvider` with empty storage at 1440 px shows the icon rail (a `navigation` named `Modules`), no `Screens` tree, and a header and rail painted with the teal chrome. This must hold with the `collapsed` value `layoutFromPin()` seeds below 1600 px: if `collapsed: true` hides or changes the rail in G, say so in the report.
- **AC2** A stored layout is unchanged.
  - **TC3** (spec) A stored v4 layout of `{ nav: 'C', rail: 'labels', topColour: 'cloud', railColour: 'stone' }` loads as saved, field for field.
  - **TC4** (spec) A stored v4 layout with no `rail` field loads with `rail: 'labels'` (the `storedBase` pin). A v3 layout (`loomtiq.layout.v3`) loads with `rail: 'labels'` and its migrated `nav`.
  - **TC5** (spec) `LAYOUT_STORAGE_KEY` is still `loomtiq.layout.v4`.
- **AC3** The first-load seed is unchanged.
  - **TC6** (spec, `products/loomtiq/apps/web/src/shell/nav-pin.spec.ts`) `layoutFromPin` returns only `collapsed` and, when the system is dark, `theme`. No spec change is expected; run the file and say it passed.
- **AC4** Reset goes to the new default.
  - **TC7** (spec) In `layout-provider.spec.tsx`, `reset()` on a layout saved as C gives `defaultLayout` (now G, teal), keeping only the view fields it keeps today (`collapsed`, `navPinned`, `siderWidth`, `aside.open`, `aside.width`) and taking `theme` from the system. Reset uses `mergeLayout(defaultLayout, ...)`, so this is the existing behaviour; the test proves it for the new default.
  - **TC8** (spec) `activePreset(defaultLayout)` is `'default'`, and `mergeLayout(defaultLayout, presetPatch('default'))` equals `defaultLayout` (item 1).
- **AC5** The web app still works.
  - **TC9** (spec) `App.spec.tsx` passes. Say how you changed `goToOrganisation`.
- **AC6** No layout id leaks.
  - **TC10** (spec) The "keeps layout ids inside the table" test in `nav-layouts.spec.tsx` passes.
- **AC7** Checks pass, run light and one at a time:
  - in `platform/ui`: `pnpm exec vitest run src/shell/layout src/shell/shell.spec.tsx src/shell/shell-frame.spec.tsx`, then `pnpm exec vitest run src/i18n/catalog.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/App.spec.tsx src/shell/nav-pin.spec.ts`;
  - `nx run platform-ui:lint` and `:typecheck`, and `pnpm exec nx run loomtiq-web:typecheck`;
  - `node tools/readability/check-baselines.mjs`.
  - Look at the shell once in Storybook (default story, light and dark) and say what you saw. Say plainly what you did not check.

## Out of scope

Turning the tabs bar or the status bar off by default (the ADR says that is a separate decision). Changing density, theme or any other field. Changing what a stored layout holds, the storage key, or `layoutFromPin`. The user-preferences `shellLayout` field (nothing in the shell reads it today; if you find a reader, stop and tell the planner). New layouts, new parts, new colours. Any screen.

=====
