# ui

Shared look and components for every loomtiq host. Ant Design 6, AG Grid Community, and the loomtiq theme (light and dark, compact and comfortable; technical plan D21).

This library currently ships the 29 P0 components (shell, master list, simple form, conflict, and deactivate). P1 and P3 components wait until a product needs them.

## Public entries

| Import                       | What it loads                                            |
| ---------------------------- | -------------------------------------------------------- |
| `@loomtiq/ui`               | Office shell, forms, lists, and the grid                 |
| `@loomtiq/ui/shell`         | Login shell, page frame, and catalog. No grid            |
| `@loomtiq/ui/layout-screen` | The Layout and colours screen. Load it from a lazy route |
| `@loomtiq/ui/grid`          | Grid wrapper only                                        |

Wrap screens in `UiKitProvider`. `timeZone` is the branch IANA zone. Dates on screen go through `formatBranchDate`, `formatBranchTime`, and `formatBranchDateTime`. Visible copy goes through `translate` and the English catalog in `src/i18n/en.ts`.

`UiKitProvider` also takes:

- `colorScheme`: `light`, `dark` or `system`. The default is `system`, which follows the operating system.
- `density`: `compact`, `comfortable` or `spacious`. The default is `compact`.

The design rules are in `DESIGN.md`.

## Commands

```bash
pnpm storybook
pnpm exec nx test ui
pnpm exec nx build ui
```

Storybook documents each P0 component.
