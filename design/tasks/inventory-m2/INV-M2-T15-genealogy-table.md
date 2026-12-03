# INV-M2-T15: Genealogy link table

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Which consumed line made which produced line is stored once, never changed, and isolated by branch (ADR-0028 D8) |
| Contract | None changed |
| Generator | **Yes:** `pnpm exec nx run core-inventory:db:generate -- --name genealogy_link`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name genealogy_link_row_level_security_and_history` |
| Copy this | `infra/schema.ts` `movementLine` (branch-owned, foreign keys on `(tenant_id, branch_id, id)`); migrations `0009_row_level_security.sql` and `0010_append_only_guard.sql`; `tests/integration/ledger.integration.spec.ts` |
| Depends on | INV-M2-T14 |
| Size | Small: about 180 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **`inventory.genealogy_link`, branch-owned:**
   - `standardColumns()`, `branchScopeColumns()`, `movement_id`, `consumed_line_id`, `produced_line_id`;
   - foreign keys to `movement` and to `movement_line` (both lines) on `(tenant_id, branch_id, id)`;
   - unique `(tenant_id, consumed_line_id, produced_line_id)`;
   - indexes on each line id, for trace in both directions.
2. **Append-only:** add it to `appendOnlyTables`, with triggers as INV-M2-T08.
3. **Repository:** `insertGenealogyLinks` in `infra/ledger-repository.ts`, one insert for many.

**Files:** change `infra/schema.ts`, `infra/migration.json`, `infra/ledger-repository.ts` and `tests/policies.spec.ts`; add the generated migrations and `meta/`; create `tests/integration/genealogy-link.integration.spec.ts`; change `README.md` (glossary: genealogy link) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T15 TC<n>`)
- **AC1** *Given* a production movement's lines, *when* links are inserted, *then* they are stored; a duplicate pair is refused (`23505`).
  - **TC1** (integration) As stated.
- **AC2** *Given* a link, *when* it is updated or deleted, *then* it is refused.
  - **TC2** (integration) As stated.
- **AC3** *Given* two tenants and two branches, *then* links are isolated (rule 1).
  - **TC3** (integration) `defineTenantIsolation`, ownership branch.
  - **TC4** (unit) `policies.spec.ts` block.
- **AC4** Checks
  - **TC5** (manual) As INV-M2-T08 TC8.

**Out of scope:** writing links in the production report (INV-M2-T16); trace (INV-M2-T19).
