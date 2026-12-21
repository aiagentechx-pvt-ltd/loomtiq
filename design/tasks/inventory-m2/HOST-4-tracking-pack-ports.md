# HOST-4: The host loads the tracking topics and gives them to inventory

| Field      | Value                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module     | `products/loomtiq/apps/api`, **plus `core/inventory/application/ports.ts` by named exception** (M2-Q5). Run alone: shared host files                                      |
| Goal       | Inventory gets the edition's attribute definitions and handling-unit types through a port, and never reads a pack file                                                    |
| Contract   | INV-M2-T05's topic schemas and `checkTrackingPack`                                                                                                                        |
| Generator  | None                                                                                                                                                                      |
| Copy this  | `products/loomtiq/apps/api/src/modules/pack-source.ts` `loadApparelStockStates` (a pack root parameter, resolving message keys to words), and `ports.ts` `inventoryPorts` |
| Depends on | INV-M2-T05, PACK-T02; **M2-Q5 answered**                                                                                                                                  |
| Size       | Small: about 120 lines. **Stop rule: past 300, stop and tell the planner**                                                                                                |

**Design decisions**

1. **Port member** in `core/inventory/application/ports.ts` `InventoryPorts`: `trackingDefinitions: () => { attributes; handlingUnitTypes }` (the parsed topic data). Read-only, and built once at start.
2. **Loader** in `pack-source.ts`: `loadTrackingDefinitions(packRoot)`. It reads both topic files, parses them with the inventory schemas, runs `checkTrackingPack`, and throws naming the file on any problem. A missing tracking file means "no definitions", so a pack without tracking still loads.
3. `ports.ts` `buildModulePorts` passes it, using `apparelPackRoot` (the existing test override).
4. Words for screens are not resolved here. The read tasks show codes; labels come with the UI task.

**Files:**

- Change `products/loomtiq/apps/api/src/modules/pack-source.ts`, `ports.ts`, `ports.spec.ts`, and `core/inventory/application/ports.ts`.
- Change `core/inventory/AGENTS.md` (the new port).

**Acceptance criteria and tests** (`HOST-4 TC<n>`)

- **AC1** _Given_ the apparel pack, _when_ ports are built, _then_ `trackingDefinitions()` returns its definitions and types.
  - **TC1** (unit, `ports.spec.ts`) As stated.
- **AC2** _Given_ a pack root whose handling-unit type requires an undefined attribute, _when_ the loader runs, _then_ it throws naming the file and the code.
  - **TC2** (unit) With a temporary pack folder.
- **AC3** _Given_ the paints pack root, _when_ `loadTrackingDefinitions` runs, _then_ it returns the paints definitions.
  - **TC3** (unit) As stated.
- **AC4** Checks
  - **TC4** (manual) Lint, typecheck and test of the api project and `core-inventory`; the api starts locally.

**Out of scope:** choosing packs per edition (ADR-0002); per-tenant packs; screens.
