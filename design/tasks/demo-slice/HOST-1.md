# HOST-1: Register inventory, purchasing and quality in the API app; wire the ports

| Field | Value |
| --- | --- |
| Module | `products/loomtiq/apps/api` only. **Stated exceptions:** one line in `core/access/application/module-plan.ts` (name the three modules); `core/*/project.json` dependency lists if the app's build needs them |
| Goal | The API starts with the three modules registered under `/v1`, their permissions in the catalogue, and every port wired in one file, so the demo flow can run. Item changes reach inventory's copies |
| Contract | The merged routes. One wiring file, `src/modules/ports.ts`, builds the three port objects; both `AppModule` and the seed (HOST-2) import it |
| Generator | None. Do not hand-edit generated files (the module list in this app is hand-written today) |
| Copy this | `src/app.module.ts` (`ReferenceModule.register`, `FinanceCoreModule.register`), `src/permissions.ts`, `src/plan-modules.spec.ts`, `src/integration/working-context.integration.spec.ts` (app boot with an injected identity) |
| Depends on | INV-T17, MD-T03, REF-T01, PUR-T05, QA-T03, PACK-T01 merged. **Runs alone** (shared hand-edited files) |
| Size | Medium: about 400 lines of source (stop at 520) |

**Design decisions**
1. **`src/modules/ports.ts`** exports `buildModulePorts({ db, resolver })`, returning `{ inventory, purchasing, quality, itemListeners, isActiveUnit }`:
   - `inventory.unitCodes` is `readUnitCodes` from `@loomtiq/reference`;
   - `inventory.stockStates()` reads `packs/industry/apparel/inventory/stock-states.json` and `i18n/en.json` once at start and returns resolved labels and rules (a small `pack-source.ts`; the pack root is a constant that tests can override; Q10);
   - `purchasing.lookupItems` is `readItemsByIds` of `@loomtiq/master-data`; `lookupSuppliers` is `readPartiesByIds`; `lookupLocations` is `readLocationsByIds` of `@loomtiq/inventory`;
   - `purchasing.receiveStock` is `(call) => call.executeNested(receiveStockCommand({ branchId: call.branchId, ports: inventoryPorts }), call.command)`;
   - `purchasing.createInspectionRequest` is `(call) => call.executeNested(createInspectionRequestCommand({ branchId: call.branchId, companyId, ports: qualityPorts }), call.command)`; the company comes from `companyOfBranch`;
   - `quality.changeStockStatus` is the same shape with `changeStatusCommand`;
   - `quality.lookupItems` and `lookupSuppliers` are the same functions as purchasing's;
   - `companyOfBranch` uses `readBranch` of `@loomtiq/org` (the branch's company);
   - `itemListeners` is an `ItemChangeListeners` with inventory's `applyItemChange` registered: the master-data item listener port;
   - `isActiveUnit` is `isActiveUnit` of `@loomtiq/reference`.
   If a port needs a module that would import another (for example quality needing purchasing), do not import it in the module; add it here.
2. **`AppModule`:** import `InventoryModule.register`, `PurchasingModule.register` and `QualityModule.register` with `catalogue`, `resolver` and the matching ports (copy how `ReferenceModule.register` is passed `scope.pool` and `scope.db`).
3. **`permissions.ts`:** add the three modules' `permissions` arrays.
4. **`core/access/application/module-plan.ts`:** add `inventory`, `purchasing` and `quality` to `OPERATIONS_MODULES` (the plan-modules spec asks for it). Run `pnpm exec nx run core-access:test`; `module-plan.spec.ts` builds its own catalogue and should not change. If it fails, stop and tell the planner (Q9). A default tenant plan has every feature, so nothing hides. The operations feature is `food-ops` after the rename branch merges; use the name `main` has when you start.
5. **Build plumbing:** add `core-inventory`, `core-purchasing`, `core-quality` (and `pack-apparel` if the pack read needs it) to the app's build `dependsOn` and aliases as the existing modules have.
6. **Branch:** the controllers already take the active branch (INV-T17, PUR-T05, QA-T03). No change here.
7. **Business date:** the quality factory's `businessDate` comes from `orgBusinessToday` for the branch (the app already has it). Wire it in the quality controller's deps through a port `businessDate(branchId)` added to `QualityPorts` if it is not already there; if it is missing, stop and tell the planner.

**Files:** Create `src/modules/ports.ts`, `src/modules/pack-source.ts`, `src/modules/ports.spec.ts`, `src/integration/modules.integration.spec.ts`. Change `src/app.module.ts`, `src/permissions.ts`, `project.json` and `tsconfig*.json` if needed, `core/access/application/module-plan.ts`.

**Acceptance criteria and tests** (`HOST-1 TC<n>`)
- **AC1** *Given* the app, *when* it starts, *then* the three modules are registered and their permissions exist.
  - **TC1** (integration) The app boots with an injected identity (copy `working-context.integration.spec.ts`); `GET /v1/inventory/stock-state-labels` answers 200 with the apparel labels (including "QC pending"); `GET /v1/inventory/locations` answers 200.
  - **TC2** (unit) `plan-modules.spec.ts` passes; every key of the three modules is in `registeredPermissions`.
- **AC2** *Given* the ports, *when* they are called, *then* they reach the right module with the branch.
  - **TC3** (unit) With a fake `executeNested`: the receive adapter runs inventory's receive command for the call's branch with the call's body; the create-request adapter runs quality's create command with the resolved company; the status adapter runs `change_status`. Each passes the call's command unchanged.
  - **TC4** (unit) The pack source returns labels with resolved text and rules that pass `stockStatesPackSchema`.
- **AC3** *Given* an item created in master data, *when* it is saved, *then* inventory has its copy in the same transaction.
  - **TC5** (integration) Create a unit and an item through `createItem` with the wiring's listeners and `isActiveUnit`; the `inventory.item_copy` row exists; a failure after the copy rolls both back.
- **AC4** Checks.
  - **TC6** (manual) `pnpm exec nx run loomtiq-api:lint`, `:typecheck`, `:test`; `pnpm db:setup:native`, then `pnpm exec nx run loomtiq-api:integration-test --skip-nx-cache` (all existing API specs unchanged); `pnpm exec nx run core-access:test`; clean build of `loomtiq-api` (delete its dist and the dist of its build `dependsOn`); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`.

**Do (in order):** 1. Confirm all dependencies are merged. 2. Failing TC1 to TC5. 3. `ports.ts`, `pack-source.ts`, then `app.module.ts`, `permissions.ts`, `module-plan.ts`. 4. TC6.

**Out of scope:** The seed (HOST-2), the web app (HOST-3), plan features, put-away, any new route.
