# ADR-0018: Navigation layouts are rows in one table

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Amends | [ADR-0015](0015-shell-layout-config.md) (the layout object's module-navigation and tone fields) |

## Context

The shell offers several ways to navigate: a rail with a module bar, a rail with a grouped list, and more to come. A separate frame per layout would copy the header, the scope switcher, the guards and the page slots each time, and each copy would need its own tests. A layout has to be cheap to add and impossible to ship half-working.

## Decision

1. **Navigation layouts are rows in one table**, `navLayouts` in `platform/ui/src/shell/layout/nav-layouts.ts`. A row maps up to six regions (`top`, `strip`, `rail`, `side`, `fly`, `title`) to navigation parts. A row is plain data.
2. **A part draws one level of navigation in one region.** It receives the navigation, the selected key, a pick callback and display options. It never receives the layout id and knows nothing about the layout it sits in. Parts live in `platform/ui/src/shell/layout/parts/` and are registered in `navParts`. The shell frame reads the row and renders the registered part into each region.
3. **A row is offered only when all its parts exist and the shared suite passes.** The suite in `nav-layouts.spec.tsx` runs every available row, with each rail value where the row has a rail:
   - every screen is reachable with the keyboard;
   - the current screen has `aria-current`;
   - every navigation landmark has its own name;
   - `main` and the page slots stay the same DOM nodes when the layout changes.

   A saved layout whose row is not available is drawn as the default row. What is stored is not changed.
4. **`nav` and `railColour` replace the old module-navigation and tone fields** in `LayoutConfig`. `nav` is a layout id. `railColour` is `ink` or `cloud` and colours the rail only. The browser storage key is versioned. A stored value of the older version is migrated once, and a value that fails the schema falls back to the defaults.
5. **No code outside the table compares a layout id.** Only the table, the layout config (the id list, schema and default), the storage migration and their tests name an id. The shared suite scans the UI sources (specs and stories excepted) for a quoted single capital letter from A to L.

## Not decided

- **Server storage.** Unchanged from ADR-0015: nothing about a layout reaches the server.
- **The default layout.** It stays the current look. Changing it needs its own amendment to ADR-0015.
- The tabs bar, the top bar colour and the other chrome colours. They change `LayoutConfig` again in later steps.

## Consequences

- Adding a layout is a table row plus the parts it needs. A new part is a file under `parts/`, an entry in `navParts` and an entry in the row. The shared suite then covers it, though a new kind of part needs its hop added to the suite's walk.
- With the rail hidden, the header shows the navigation menu button, the one narrow screens get. On a wide screen its drawer lists the modules only. On a narrow screen it lists modules and screens. "All modules" in the header is the product switcher and has nothing to do with this.
- The title region is rendered as the first child of `main`, before the page-title slot, because the slot is a portal target and must keep its place.
- No visible change for the default user.
