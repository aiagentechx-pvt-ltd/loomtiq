# INV-M2-T10: Handling-unit table

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A handling unit (a roll, a carton, a drum) is stored with its code, type and parent, isolated by tenant. Its attribute values use the same history table as lots. A stock key's handling unit is a real foreign key |
| Contract | None changed |
| Generator | **Yes:** `pnpm exec nx run core-inventory:db:generate -- --name handling_unit`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name handling_unit_row_level_security` |
| Copy this | INV-M2-T08's `lot` table, migrations and tests; `infra/schema.ts` `location` (`location_parent_fk`, a self-reference) |
| Depends on | INV-M2-T09 |
| Size | Medium: about 260 lines, not counting generated files. **Stop rule: past 560, stop and tell the planner** |

**Design decisions** (ADR-0028 D2, D4, D6)
1. **`inventory.handling_unit`, tenant-owned.**
   - Columns: `standardColumns()`, `code`, `type_key` (pattern `^[a-z0-9_]{1,40}$`; the pack checks the value in posting), `parent_handling_unit_id` (self foreign key on `(tenant_id, parent_handling_unit_id)`).
   - Uniques: `(tenant_id, id)` and `(tenant_id, code)`.
   - Checks: code length 1–100; not its own parent.
   - No state column (D4). Not append-only: the parent changes by nesting (INV-M2-T14), audited by the write path.
2. **`attribute_value` gains `handling_unit_id`**, with a foreign key to `handling_unit`. `lot_id` becomes nullable, with a check that exactly one of the two is set. Index `(tenant_id, handling_unit_id)`.
3. **Stock key:** foreign key `(tenant_id, handling_unit_id)` → `handling_unit (tenant_id, id)`.
4. **Repository `infra/handling-unit-repository.ts`:**
   - `createHandlingUnit` (a duplicate code is refused, naming the code; see INV-M2-T11);
   - `findHandlingUnitByCode`;
   - `findHandlingUnits(tx, ids)` (one query);
   - `currentAttributesOfHandlingUnits` (as INV-M2-T08's lot version; share the query shape, R10).

**Files:**
- Change `infra/schema.ts`, `tests/policies.spec.ts` and `infra/lot-repository.ts` (the shared attribute read); add the generated migrations and `meta/`.
- Create `infra/handling-unit-repository.ts` and `tests/integration/handling-unit.integration.spec.ts`.
- Change `README.md` (glossary: handling unit, handling-unit type, parent) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T10 TC<n>`)
- **AC1** *Given* a code, *when* a handling unit is created twice with it, *then* the second is refused (`23505`).
  - **TC1** (integration) As stated.
- **AC2** *Given* an attribute value, *when* it names both a lot and a handling unit, or neither, *then* it is refused (`23514`).
  - **TC2** (integration) As stated; INV-M2-T08's tests still pass.
- **AC3** *Given* a handling unit, *when* it names itself as parent, *then* it is refused.
  - **TC3** (integration) As stated.
- **AC4** *Given* two tenants, *then* the database isolates `handling_unit` (rule 1).
  - **TC4** (integration) `defineTenantIsolation`, ownership tenant.
  - **TC5** (unit) `policies.spec.ts` block.
- **AC5** Checks
  - **TC6** (manual) As INV-M2-T08 TC8.

**Out of scope:** posting with handling units (INV-M2-T11); nesting rules (INV-M2-T14).
