# T02: The app shell from the design: icon rail, fly-out module panels and the top bar

| Field | Value |
| --- | --- |
| Area | `platform/ui/src/shell` (the layout config, the rail, the header) and the loomtiq web app's shell settings |
| Goal | loomtiq's default shell looks and works like the approved design: a narrow icon rail of modules whose page list slides out and can be pinned, and a top bar with the product name, the plant switcher, search, notifications and the account |
| Contract | None. The shell's layout object (`LayoutConfig`, [ADR-0015](../../decisions/0015-shell-layout-config.md), [ADR-0018](../../decisions/0018-navigation-layouts.md)) gains one optional field, `navPinned` (default `false`); older saved layouts still load |

**Updated 25 Nov 2026:** the shell already has layout **G** (an icon rail with a fly-out panel, click to open). This task adds what G lacks, on G only: open on hover and focus (short delay; Escape closes), Keep open and Collapse, a kept-open panel that pushes the page instead of covering it, the pin remembered in `navPinned`, the design's rail and fly widths (68 and 244 px), item size and marker through G's row in the layout table, and a modules-only rail with the product mark as the home link. The header keeps its contents in every layout; Settings and Help stay in the account menu. **The default layout doesn't change in this task** until the owner amends ADR-0015. Where the text below says otherwise, this paragraph wins.
| Generator | None |
| Copy this | The existing navigation layouts in `platform/ui/src/shell/layout/` and `parts/rail.tsx`. Add to them; don't build a second shell |
| Depends on | The shell as it is (all navigation layouts, the modules launcher and pins, Ctrl K search, the account menu, the plant step), the web app's menu, and T03 (the theme) |
| Size | About two days |

## The design

The approved screen design, version of 25 Nov 2026, applies one shell to every desktop and tablet screen. Measured from the design:

**Rail (left, full height)**
- 68 px wide, in the chrome colour. At the top, the product mark, linking home.
- One 48 × 48 px icon button per module, each with an `aria-label`. On tablets they are 52 px. A module with items needing attention shows a small red count badge.
- The current module is marked with a filled button and a 4 px bar on its left edge.
- At the bottom, after a spacer: a link to the floor app, then Settings and Help.

**Fly-out panel (one per module)**
- 244 px wide, white, beside the rail. It holds the module's name, a **Keep open** / **Collapse** button, then the module's pages as links. The current page is marked with `aria-current="page"`. A page can show a red count.
- It opens on hover and on keyboard focus inside the module's item (`:focus-visible`), and closes when they leave.
- **Pinning:** clicking the module's icon, or Keep open, pins its panel. The icon button carries `aria-expanded`. On desktop a pinned panel pushes the page right by 244 px. One panel is pinned at a time; pinning another replaces it. Collapse, or a second click, unpins it.
- The pin is remembered with the rest of the layout, like the side menu's collapsed state today.

**Top bar (above the page, chrome colour, 64 px)**
- The product name, from configuration.
- The plant switcher: a green dot, the current plant and a caret. It opens the same plant step as today.
- Search, with the hint "Search screens, records and commands…" and the `Ctrl K` key cap: the search the shell already has.
- Notifications: an icon button with a count, labelled for screen readers ("Notifications, 12 new").
- The account: initials in a circle, labelled with the person's name. It opens the account menu the shell already has, which holds Sign out.

**Narrower windows (container queries, as in the design)**

| Width | Change |
| --- | --- |
| Below 1280 px | A pinned panel overlays the page instead of pushing it. Controls, tabs and checkboxes grow to 44 px; rail buttons to 52 px |
| Below 900 px | The product name and the `Ctrl K` hint are hidden |
| Below 600 px | The rail becomes a row across the top. The fly-out panel drops down under it, full width, at most 520 px tall. Search moves to its own full-width line |

## Do

1. Read the shell as it is: the navigation layouts, the rail, the header, the launcher and pins. Check whether one of the existing layouts already gives the rail and fly-out. If one does, adjust it. If none does, add one layout id for it. Either way, write down which in the task's notes before writing code.
2. Make the design's layout loomtiq's default (`defaultLayout`). People keep a layout they have saved.
3. The menu comes from the web app: the rail's modules and each panel's pages are the app's menu groups and screens. Counts come from the app, and none are shown until a module provides one.
4. **Look.** Sizes, spacing and behaviour come from the design. Colours and the font come from the theme's tokens and chrome colour sets, never from hex values in the shell's code. T03, which runs first, puts the design's values and its teal chrome set into the theme.
5. Add or update stories for the shell: rail only, a fly-out open, a panel pinned; each in light and dark, at 1440, 1194, 834 and 390 px.

## Acceptance criteria and checks

- **AC1** It works like the design.
  - **TC1** (unit) Hovering a module, or tabbing into it, shows its panel; leaving hides it. Clicking the icon pins it, sets `aria-expanded="true"`, and the panel stays open after the pointer leaves.
  - **TC2** (unit) Pinning a second module unpins the first. Collapse unpins.
  - **TC3** (unit) The current page's link has `aria-current="page"`, and its module's icon is marked current.
  - **TC4** (unit) A pinned panel pushes the page on wide screens and overlays it below 1280 px.
- **AC2** Keyboard and screen readers.
  - **TC5** (unit) Every rail and top-bar button has an accessible name. Tab moves through the rail, then the open panel's links. Escape closes a panel that isn't pinned and returns focus to its icon.
  - **TC6** An axe check of the shell stories reports no violations in light and dark.
- **AC3** Saved layouts survive.
  - **TC7** (unit) A layout saved before this change still loads. The new default applies only to people with no saved layout.
- **AC4** It matches the design.
  - **TC8** (manual) At 1440, 1194, 834 and 390 px wide, the shell matches the design's desktop, tablet-landscape, tablet-portrait and phone layouts. Screenshots go with the task's notes.
- **AC5** The existing shell tests and the layout screen's tests pass.

## Out of scope

The pages themselves (inventory, goods receipt and so on), the notification centre's content, the floor app, and the theme's values (T03).
