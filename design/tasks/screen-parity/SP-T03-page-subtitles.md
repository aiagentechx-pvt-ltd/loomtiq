# SP-T03: Page subtitles from the route registry

Drafted by the planner's assistant (4 Dec 2026). **Status: ready. Runs alone** (it edits `registry.ts`, a shared file: no other task may touch `registry.ts` or `layout.tsx` while it is open). No contract change.

Plain words: every mockup page has a title and, under it, one grey line saying what the page is for. The host frame (`products/loomtiq/apps/web/src/shell/layout.tsx`, lines 355-359) draws the title from the route's `title` but passes no subtitle, although `PageFrame` already has a `subtitle` prop. This task lets a route name a subtitle key and makes the host pass it. It sets four of them.

| Field | Value |
| --- | --- |
| Module | `products/loomtiq/apps/web`. Files: `src/modules/registry.ts`, `src/shell/layout.tsx`. Allowed paths outside them: the `purchasing.*`, `inventory.*` and `quality.*` blocks in `platform/ui/src/i18n/en.ts` (one new key each, kept inside the owning block), and the specs named below |
| Goal | A route can say "my page has this subtitle"; the inbound board, stock explorer, storekeeper home and inspector worklist do |
| Contract | None. `WebRoute` (the route handle) gains one optional field: `subtitleKey?: MessageKey` |
| Generator | None. The route list is hand-written; if a generator wrote any file you touch, run it instead of editing |
| Copy this | The `title` and `ownsFrame` fields in `registry.ts` (lines 14-35) for the field and its doc comment; the way `layout.tsx` passes `titleKey` to `PageFrame` for the call |
| Depends on | Nothing |
| Size | Small: about 80 changed lines including tests. **Stop rule: if the diff passes 150 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9). Words are catalogue keys (rule 8: no industry word, no client or system name).

## What to do

1. In `registry.ts`, add `subtitleKey?: MessageKey` to `WebRoute`, with a one-line comment: the line under the page title. Beside `ownsFrame`.
2. In `layout.tsx`, where `PageFrame` is drawn for a route that does not own its frame, pass `subtitle={route?.subtitleKey ? t(route.subtitleKey) : undefined}`. A route with no `subtitleKey` draws exactly what it draws today. A route that `ownsFrame` is unchanged.
3. Add one key to each owning block of `platform/ui/src/i18n/en.ts` (read `catalog.spec.ts` first) and set it on the route:

| Route (`registry.ts`) | Key | English |
| --- | --- | --- |
| `purchasing/inbound` | `purchasing.subtitle` | Everything arriving at this branch, from expected receipt to put-away, in one place. |
| `inventory/stock` | `inventory.subtitle` | Every stock line with one clear state. Select a line to see its history. |
| `inventory/home` | `inventory.home.subtitle` | Your stock by state. Open a state to see its lines. |
| `quality/worklist` | `quality.subtitle` | Every inspection request in one queue, by where it is. |

   Those are the neutral words: no plant name, no ERP name, no industry word.

## Acceptance criteria and checks

Name each test after its case (`SP-T03 TC1`).

- **AC1** The host passes the subtitle.
  - **TC1** (spec, the web app's layout or app spec, whichever already renders a route inside the shell) A route with a `subtitleKey` shows its text once, directly under the level-1 heading; the heading is drawn once.
  - **TC2** A route without a `subtitleKey` shows no subtitle element.
  - **TC3** A route with `ownsFrame` is drawn as before.
- **AC2** The four routes.
  - **TC4** (spec, `registry.parity.spec.ts` or a new small spec) Each of the four routes above has a `subtitleKey` and the catalogue has a word for it.
- **AC3** Checks pass, run light and one at a time:
  - `pnpm exec nx run loomtiq-web:typecheck` and `:lint`;
  - in `platform/ui`: `pnpm exec vitest run src/i18n/catalog.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/modules/registry.parity.spec.ts src/shell/breadcrumbs.spec.ts src/modules/slice-pages.spec.tsx`, and the spec you used for TC1;
  - `node tools/readability/check-baselines.mjs`.
  - Open the four pages once and say what you saw. Say plainly what you did not check.

## Out of scope

The page bodies (PUR-T01c, INV-T37, QA-T09). A greeting with a person's name as the page title: the host takes a title key and no variables for the storekeeper home, so a name in the title is a later host change (see the README). Subtitles for any other route. Any contract change.

=====
