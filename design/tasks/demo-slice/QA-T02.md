# QA-T02: `core/quality` plumbing, schema, and the create-inspection-request command

| Field | Value |
| --- | --- |
| Module | `core/quality` only |
| Goal | The module builds and tests like the other core modules, stores inspection requests and dispositions in a `quality` schema isolated by tenant and branch, and creates a request through a command with a receipt and a gapless number. Purchasing calls it through a port the host wires |
| Contract | `quality-request.ts` (with DEMO-C1's `stockKeyId`) and `quality-result.ts` (`dispositionStates`): `createInspectionRequestSchema`, `inspectionRequestResultSchema`, `inspectionRequestStates`. QA-T00 and ADR-0026 |
| Generator | `pnpm exec nx run core-quality:db:generate -- --name quality_tables`, then `pnpm exec nx run core-quality:db:generate -- --custom --name row_level_security`. Never hand-edit a generated file |
| Copy this | PUR-T02's plumbing description and `core/master-data` for the build and test files; `core/purchasing/application/purchase-order.ts` (PUR-T03) for a command with numbering and ports |
| Depends on | DEMO-C1 merged |
| Size | Medium to large: about 450 lines of source (stop at 560). The plumbing is about 60 of those |

**Design decisions**
1. **Plumbing** exactly as in PUR-T02 (`integration-test` target, a vitest integration config, build `dependsOn` for decimal, quantity, tenancy, auth, audit, write, numbering, contracts and the aliases). Check the clean build.
2. **`quality.inspection_request`,** branch-owned: `number` (text, not null, unique per tenant), `kind` and `source` (CHECKed from the contract lists), `source_module`, `source_type`, `source_id`, `source_line_id` (text, null), `item_id` (checked id), `variant_id` (null), `supplier_id` (null; checked id), `stock_key_id` (text, null), `lot_code`, `lot_value` (`quantityColumn`) and `lot_unit` (text), `due_date` (null), `priority` (CHECK), `state` (CHECK `inspectionRequestStates`), `previous_request_id` (null), `note` (null). A unique index on `(tenant_id, source_module, source_type, source_id, source_line_id)` where the line id is not null, so one GRN line makes one request.
3. **`quality.disposition`,** branch-owned: `request_id` (composite foreign key to the request, unique per tenant, so one disposition per request in the slice), `action` (CHECK `dispositionActions`), `state` (CHECK `dispositionStates`), `reason` (null), `movement_id` (null; checked id), `decided_by_name` (text). Updated never (it is written once).
4. **`createInspectionRequestCommand({ branchId, companyId, ports })`** (module `quality`, name `create_inspection_request`, key `quality.request.save`): items must exist and be active and suppliers (when given) active, through `QualityPorts.lookupItems` and `lookupSuppliers`; `variantId` must be null (`notSupportedYet`); the request is created in state **`ready`** (Q2). Allocates the `inspection_request` number (`INSP-{seq:5}` in the seed) after validation. The result is `{ commandId, requestId, version: 1, state }`.
5. **Ports** (`application/ports.ts`): `lookupItems`, `lookupSuppliers` (maps of id to `{ id, code, name, active }`), `changeStockStatus(call)` (`{ executeNested, branchId, command }`, used in QA-T03), `companyOfBranch` (the controller, QA-T03).
6. **Permissions** (`domain/permissions.ts`): `requestSave`, `requestView` (module `quality`, menu `request`, group `transaction`). Export `permissions`.

**Files:** Create `vitest.integration.config.ts`, `application/ports.ts`, `application/create-request.ts`, `domain/permissions.ts`, `infra/request-repository.ts`, `tests/permissions.spec.ts`, `tests/policies.spec.ts`, `tests/module-boundary.spec.ts`, `tests/integration/inspection-request.integration.spec.ts`, generated migrations. Change `infra/schema.ts` (keep `quality`), `project.json`, `tsconfig.build.json`, `vitest.config.ts`, `index.ts`, `README.md` (glossary: inspection request, state `ready`, disposition), `AGENTS.md`. Don't touch other modules.

**Acceptance criteria and tests** (`QA-T02 TC<n>`)
- **AC1** *Given* clean `dist` folders, *when* `core-quality` builds, *then* it passes.
  - **TC1** (manual) Delete the dist folders of `core-quality` and its dependencies, then `pnpm exec nx run core-quality:build --skip-nx-cache`.
- **AC2** *Given* a request, *when* it is created, *then* it is stored, numbered and `ready`.
  - **TC2** (integration) A request from a goods receipt line stores source fields, `stock_key_id`, lot code and exact quantity and unit, state `ready`, number `INSP-00001` (the test creates the series), version 1.
  - **TC3** (integration) A second request for the same goods receipt line is refused (unique index), and the refusal rolls the number back; a replay with the same command id returns the first result.
  - **TC4** (integration) An unknown or inactive item, an inactive supplier, a variant and a missing stock key where the source is `goods_receipt` but `inventory` is switched off (null `stockKeyId`) are handled: the first three refused with their fields; a null `stockKeyId` is allowed.
- **AC3** *Given* wrong values, *when* they are stored, *then* the database refuses.
  - **TC5** (integration) A state `done`, a kind `rush`, a zero lot quantity, and a second disposition for one request are refused (`23514` or `23505`); a disposition naming a request of another branch is refused (`23503`).
- **AC4** *Given* two tenants and branches, *when* one reads the other's rows, *then* the database stops it.
  - **TC6** (integration) `defineTenantIsolation` for `quality.inspection_request` and `quality.disposition` (ownership `branch`).
- **AC5** *Given* the migrations, *when* the database is built, *then* both tables have forced row-level security.
  - **TC7** (unit) `tests/policies.spec.ts` finds both blocks.
  - **TC8** (manual) The schema check from the common block lists both tables.
- **AC6** *Given* the module, *when* its source is read, *then* it imports no peer module.
  - **TC9** (unit) `tests/module-boundary.spec.ts` (copy inventory's): no import of `@loomtiq/purchasing`, `@loomtiq/inventory` or `@loomtiq/master-data`.
- **AC7** Checks.
  - **TC10** (manual) `pnpm exec nx run core-quality:lint`, `:typecheck`, `:test`; `pnpm exec nx run core-quality:integration-test --skip-nx-cache`; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`; the quality word check (`-- core/quality`). The existing `name.spec.ts` is unchanged.

**Do (in order):** 1. Plumbing; run TC1. 2. Failing TC7, TC9, TC8-style schema tests, then TC2 to TC6. 3. Schema, generator, migration, repository, command. 4. TC10, README, AGENTS.

**Out of scope:** The decision command and reads (QA-T03). Standards, sampling, results, scoring, approvals, retests, the event from purchasing, cancel and mark-ready commands.
