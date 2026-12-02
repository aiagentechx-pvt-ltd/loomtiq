# UI-T01: Demo screens look and feel

Written by Claude Code (planner), 2 Dec 2026, from the owner's dry run. **Ready.** The demo flow works on real data, but the screens are not demo quality. The owner: "make sure you make the alignments and look and feel".

| Field | Value |
| --- | --- |
| Module | `core/purchasing/ui`, `core/quality/ui`, `core/inventory/ui` and the slice pages in `products/loomtiq/apps/web/src/modules/` |
| Goal | Every slice screen follows `platform/ui/DESIGN.md`: one heading, aligned fields with labels, a sticky action bar, readable units and numbers |
| Contract | None. If a fix needs a contract field (for example a unit's short label), stop and ask |
| Copy this | `EntityPage` and `FormSection` for the record layout; `ListPage` for lists; `StatusChip`, `InlineAlert`, `Button kind="link"` |
| Depends on | Nothing |
| Size | No size stop; split into one commit per screen if it helps review |

Read `platform/ui/DESIGN.md` (Record forms; Lists, drawers and buttons; Shared pieces) before changing anything. Use only `@loomtiq/ui`, never `antd` directly, and never override `.ant-*` styles (rule 9).

## The receiving screen (seen in the dry run)

1. **Breadcrumb and title.** The last breadcrumb shows the expected receipt's UUID. Show its number (`ER-00002`). One page heading only: "Goods receipt · ER-00002". Remove the second "Receiving" heading.
2. **Summary at the top.** A read-only lead: purchase order number, supplier name, expected date, receiving location. Data the screen already loads; if any of it is not loaded, say so and skip it.
3. **Units.** Lines show `H87` (the UN/ECE unit code). Show the unit's short label ("pcs", "m", "kg") that the unit directory already provides. If the screen has no access to it, stop and ask; do not hard-code a map.
4. **Lines.** All lines in one card, one row per line, separated by a hairline, with the same columns in every row: item (code and name), expected, open on PO, counted, difference with its chip, location, lot. Every control has a visible label, including the location. Numbers right-aligned with their unit.
5. **Line actions.** "Show declared units" and "Add discrepancy" are `Button kind="link"`, small, inside the line's row; never full-width, and never floating between lines.
6. **Action bar.** Save draft, Discard and Confirm in a bar that stays in view at the card's right edge, 8px apart, as `EntityPage` does. Confirm is primary. Discard is low-weight (`kind="text"` or danger text), placed apart from Confirm.
7. **States.** Loading uses the kit's skeleton or a centred spinner, not a bare "Loading" line. A refusal from the API shows in an `InlineAlert` naming the field.

## The other slice screens

Open each with the seeded data and apply the same rules: one heading, a human number in the breadcrumb (never a UUID), labelled and aligned fields, units as short labels, numbers right-aligned, a sticky action bar, `EmptyState` when a list is empty.

- Purchasing → Inbound (`inbound-page.tsx`)
- Quality → worklist and the decision screen (`worklist-page.tsx`, `disposition-page.tsx`)
- Inventory → stock explorer and home (`stock-page.tsx`, `home-page.tsx`)

## How to check

The dev servers run on the owner's machine (web 4200, API 3000, IAM 3100) with seeded data. Don't restart or reset them. Vite reloads your changes.

- **TC1** Each screen above renders with the seeded data and meets the rules in this file. List what you changed per screen in Done.
- **TC2** Existing tests still pass: `loomtiq-web:test` (run with fewer workers if the machine is busy), and the `core-purchasing`, `core-quality` and `core-inventory` unit tests. Update a test only where it asserted the old layout, and say which.
- **TC3** Lint and typecheck of every touched project; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.
- **Out of scope:** new features, new API fields, the theme itself, other modules' screens.
