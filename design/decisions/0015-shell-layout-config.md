# ADR-0015: The shell layout is one serialisable object

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Builds on | [Technical plan](../technical-plan.md) D21 (UI library) |
| Amended by | [ADR-0018](0018-navigation-layouts.md) (navigation layouts replace the module-navigation and tone fields) |

## Context

People use the shell differently: a data-entry clerk on long sessions, a manager on a wide screen, a warehouse floor at night. One fixed frame forces one compromise on all of them. There is no dedicated designer, so the variants must come from one engine and written rules, not from per-screen styling.

## Decision

1. **The layout is one plain object**, `LayoutConfig`, in `platform/ui/src/shell/layout/config.ts`: rail, navigation, navigation side, collapse, widths, side panel, page chrome, status bar, theme and density. It holds no functions and no components.
2. **A zod schema validates it**, and `mergeLayout` clamps widths to the schema's ranges (side navigation 184 to 400, side panel 280 to 640). Stored or incoming values are parsed, never trusted.
3. **Presets are named patches** over the default object. A preset is data, not code. An edit other than resizing, collapsing or opening the side panel clears the preset name.
4. **The default is the current look:** compact density, light theme, labelled rail.
5. **Saved per browser for now.** The layout is kept in the browser's local storage and merged over the defaults on load, so new fields fill in.

## Not decided

- **Server storage.** Role defaults, tenant defaults and a per-user saved layout need an API and a permission model. The object is shaped so they can be added later as extra layers of patches. Until then nothing about a layout reaches the server, and the API refuses to write one.
- Whether a tenant may lock fields of the layout.

## Consequences

- Adding a layout option is a field in the type, the schema and the default, plus a story. Old stored values still load, because they merge over defaults.
- Preset and layout labels are translation-catalogue keys, in English only.
