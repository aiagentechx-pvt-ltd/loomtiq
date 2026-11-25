# G01: A generated core module's barrels are reachable, so knip needs no layer-barrel entry

| Field | Value |
| --- | --- |
| Area | `tools/workspace-plugin/src/generators/module/` (core tier only: `core-module.ts`, and `generator.ts` only where it must call it), its spec; `knip.json` (remove one line); `core/inventory/{index.ts,api/index.ts,application/index.ts,domain/index.ts,infra/index.ts}` brought to what the fixed generator writes; `readability-baseline.knip.json` only if a finding disappears (it may only shrink) |
| Goal | Remove the `core/*/{api,application,domain,infra}/index.ts` entry line that an earlier quality change added to `knip.json`, without knip failing. That line hides unused exports in every core module's layer barrels |
| Contract | None |
| Generator | This task changes it |
| Copy this | `core/org/index.ts` for how a module's root `index.ts` exposes its layers; the existing tests in `generator.spec.ts` (virtual tree) |
| Depends on | The knip change for core module barrels, on `main` |
| Size | Small |

## Background

The generator's stub `core/<name>/index.ts` imports `./api/inventory.module` and `./domain/name` directly, so the layer barrels (`api/index.ts`, `application/index.ts`, `domain/index.ts`, `infra/index.ts`) are reachable from nothing. The `application` and `infra` barrels export placeholder constants (`applicationLayer`, `infraLayer`) that no one uses. knip flagged them all, and the knip fix made every core layer barrel an entry, which also stops knip reporting unused exports in the existing modules' layer barrels.

## Do

1. Change the core-tier stub so every file it writes is reachable from the module's root `index.ts`, or isn't written. Choose the smallest of these and say why: the root `index.ts` exports through the layer barrels (`export { InventoryModule } from './api'`); a layer with nothing real yet gets no barrel and no placeholder constant (R9, R13), or a README line instead. Product-tier output must not change.
2. Bring `core/inventory`'s generated files to exactly what the fixed generator writes. Don't touch `core/inventory/ui/` (INV-T09's code).
3. Remove the layer-barrel line from `knip.json`. Keep the other four lines that change added.
4. If knip now reports the existing modules' layer barrels again (`core/org`, `core/access`, …), their findings come back **from the baseline as it was before the knip fix**, never as new entries. If that isn't possible within "baselines only shrink" (compared with `origin/main`), stop and report the numbers.

## Acceptance criteria and checks

- **AC1** The generator writes nothing unreachable.
  - **TC1** (unit, `generator.spec.ts`) A core module generated into a virtual tree: each `.ts` file it writes outside `ui/` and `tests/` is imported, directly or through barrels, from the module's `index.ts`, or is a config file (`drizzle.config.ts`, `vitest*.config.ts`). Name the test after the behaviour.
  - **TC2** (unit) The product-tier tests pass unchanged.
- **AC2** knip needs no layer-barrel entry.
  - **TC3** `knip.json` has no `core/*/{api,application,domain,infra}/index.ts` line, and `pnpm readability:knip-jscpd` passes.
  - **TC4** `node tools/readability/check-baselines.mjs` passes.
- **AC3** Nothing else broke.
  - **TC5** `workspace-plugin` lint and tests; `core-inventory` lint and typecheck; `loomtiq-api` typecheck.

## Out of scope

INV-T09's `ui/` code. Making the generator add the eslint public-entry line for a new `ui/` (a separate follow-up). Any existing module's code.
