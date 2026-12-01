# G02: Each core module's screens get their own `ui/tsconfig.json`

Written by Claude Code (planner), 30 Nov 2026. **Ready.** It follows from the review of UI-T01.

| Field | Value |
| --- | --- |
| Area | `tools/workspace-plugin` (the core-tier module generator) and `core/inventory` (the one existing core module with screens). **A stated exception** to one module per task: the generator change and the one module it already produced must change together, or the two would disagree |
| Goal | A core module's server project typechecks only server code, with Node types. Its screens (`ui/`) typecheck with browser and JSX settings, in their own project. Today `core/inventory/tsconfig.json` carries `jsx`, `dom` and `vite/client` only because two `ui/*.ts` files import `@loomtiq/ui/form`, and Vitest resolves path aliases through the nearest `tsconfig` |
| Contract | None |
| Generator | This task changes the generator. Prove it by running it into a scratch name with `--dry-run`, and in its own spec |
| Copy this | `tools/workspace-plugin/src/generators/module/core-module.ts` (where the core `tsconfig.json` excludes `ui/index.ts` and `ui/**/*.tsx`, and where `ui/project.json` is written) and its `generator.spec.ts`. For browser settings, copy `platform/ui/tsconfig.json` (or `tsconfig.lib.json` if that is where `jsx` and `dom` live) |
| Depends on | UI-T01 on `main` |
| Size | Small: about 120 lines including the spec. Stop and tell the planner if the diff passes 250 |

## Do

1. **The generator, for `--tier=core`:**
   - The module's `tsconfig.json` excludes all of `ui/**`, not just `ui/index.ts` and `ui/**/*.tsx`.
   - It writes `ui/tsconfig.json`, which extends the base. It has `jsx: react-jsx`, `lib` with `dom` and `dom.iterable`, `types` with `vite/client` and `vitest/globals`, `noEmit: true`, and `include` of `**/*.ts` and `**/*.tsx`.
   - It adds a `typecheck` target to `ui/project.json`: `tsc -p tsconfig.json` with `cwd` set to the ui folder. Copy the shape of the module's own `typecheck` target, if it has one. If not, copy how another web-tagged library declares it.
   - Add spec cases to `generator.spec.ts` for each point.
2. **`core/inventory`:**
   - Make the same three changes by hand, exactly as the generator now writes them. Do not re-run the generator over an existing module.
   - Remove `jsx`, `lib` and `vite/client` from `core/inventory/tsconfig.json`, returning it to the generator's server shape.

## Acceptance criteria and checks

- **AC1** The generator writes the split.
  - **TC1** (unit, `generator.spec.ts`) A generated core module's `tsconfig.json` excludes `ui/**`. It has a `ui/tsconfig.json` with the settings above, and a `ui/project.json` with a `typecheck` target. A `products` (edition) module is unchanged.
- **AC2** Inventory follows it.
  - **TC2** `core/inventory/tsconfig.json` has no `jsx`, `dom` or `vite/client`. `pnpm exec nx run core-inventory:typecheck --skip-nx-cache` passes, and so does `core-inventory-ui:typecheck`.
  - **TC3** The inventory screen specs pass unchanged: `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` and `storekeeper-home.spec.tsx`. Run them through `loomtiq-web:test`, filtered to those files. This proves Vitest resolves `@loomtiq/ui/form` through the new `ui/tsconfig.json`.
  - **TC4** `core-inventory:build` passes from clean `dist` folders. The server build still excludes `ui/`.
- **AC3** Checks: lint, typecheck and test of `workspace-plugin`, `core-inventory`, `core-inventory-ui` and `loomtiq-web`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`. If knip now treats `ui/tsconfig.json` or a `ui` file differently, stop and tell the planner. Don't add an ignore.

## Out of scope

The module `CLAUDE.md` and `.agents/rules` files the generator doesn't write (a later task). Any other core module: none has a `ui/` folder yet. Changes to `platform/ui`.
