# MD-T03: Party (supplier): table, create, and lookups of parties and items

| Field | Value |
| --- | --- |
| Module | `core/master-data` only |
| Goal | A supplier exists as a party in master data: stored with a code, a name and the role `supplier`, never deleted, isolated by tenant, created through the write path. Other modules can look up parties and items by id through master data's `index.ts` (the host passes these to purchasing and quality as ports) |
| Contract | DEMO-C1: `createPartySchema`, `partySchema`, `partyMessages`, `partyLimits`. ADR-0025 decision 2 |
| Generator | `pnpm exec nx run core-master-data:db:generate -- --name party`, then `pnpm exec nx run core-master-data:db:generate -- --custom --name row_level_security` (numbers `0003` and `0004`). Never hand-edit a generated file |
| Copy this | `core/master-data/infra/schema.ts` (`item`), `infra/item-repository.ts` (`insertItem`, `findItem`), `application/item.ts` (`createItem`, the `executeWrite` command), `application/item-feed.ts`, `domain/permissions.ts`, `tests/integration/item.integration.spec.ts` |
| Depends on | DEMO-C1 merged. No other schema task open in this module |
| Size | Medium: about 330 lines of source (stop at 450) |

**Design decisions**
1. **`master_data.party`**, tenant-owned: `uuidV7PrimaryKey`, `standardColumns()`, `code` (unique per tenant ignoring case, 1 to 40), `name` (1 to 200 after trim), `role` (text, CHECK from `partyRoles`), `active` (boolean, default true), unique `(tenant_id, id)`. **One role per party** in the slice: ADR-0025 plans `party_role` rows (Q8).
2. **`createParty(deps, body)`**: `executeWrite`, corporate only (`assertCorporate`), permission `master-data.party.save`; a taken code is `invalid` on `code` with `partyMessages.codeTaken` (`uniqueField`). It returns `partySchema`.
3. **Lookups, exported from `index.ts`:**
   - `readPartiesByIds(tx, ids)` returns `PartyData[]`;
   - `readItemsByIds(tx, ids)` returns `ItemData[]`.
   - Each takes at most `partyLimits.lookupIdsMax` ids, runs one query (R23) and omits unknown ids. Each is used by the host's ports (HOST-1).
4. **Permission:** add `partySave` (group `master`) and register it in `permissions`. No view key: nothing reads parties through a screen.
5. A paged party list is out of scope (no caller).

**Files:** Create `infra/party-repository.ts`, `application/party.ts`, `application/lookups.ts`, `tests/integration/party.integration.spec.ts`. Change `infra/schema.ts`, `infra/item-repository.ts` (`findItemsByIds`), `domain/permissions.ts`, `tests/permissions.spec.ts`, `tests/policies.spec.ts`, `tests/schema.spec.ts` (the new table name), `index.ts`, `README.md` (glossary: party, supplier; troubleshooting row "party code already taken"), `AGENTS.md` (only the party write path writes `party`). Don't touch `project.json`, other modules, any merged migration.

**Acceptance criteria and tests** (`MD-T03 TC<n>`; neutral names, no industry words)
- **AC1** *Given* a party, *when* it is created and read, *then* values are exact and the database guards them.
  - **TC1** (integration) A corporate user creates "Acme Supplies" with code `SUP-001`; the stored row has role `supplier`, `active` true, version 1, the standard columns.
  - **TC2** (integration) A second code differing only by case is refused on `code` (message from the contract); the other tenant may use it. A blank name or a 41-character code is refused by the contract.
  - **TC3** (integration) A branch or company user is refused (`AUTH-005`); a caller without `master-data.party.save` is refused.
- **AC2** *Given* ids, *when* parties and items are looked up, *then* one query returns the known ones.
  - **TC4** (integration) Three party ids (one unknown) return two parties; an inactive party is returned with `active` false; more ids than `lookupIdsMax` is refused.
  - **TC5** (integration) `readItemsByIds` does the same for items; both run one statement (assert the count); an empty list runs none.
- **AC3** *Given* two tenants, *when* one reads the other's rows, *then* the database stops it.
  - **TC6** (integration) `defineTenantIsolation` for `master_data.party` (ownership `tenant`); lookups of the other tenant's ids return nothing.
- **AC4** *Given* the migrations, *when* the database is built, *then* the table has forced row-level security and cannot be deleted from through the write path.
  - **TC7** (unit) `tests/policies.spec.ts` finds the `party` block; the repository has no delete function (check in review).
  - **TC8** (manual) The schema check from the common block lists `master_data.party` as forced and restricted.
- **AC5** Checks.
  - **TC9** (manual) `pnpm exec nx run core-master-data:lint`, `:typecheck`, `:test`; `pnpm exec nx run core-master-data:integration-test --skip-nx-cache`; clean build of `core-master-data` and its dependencies; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd`; the master-data word check. All earlier specs unchanged.

**Do (in order):** 1. Failing TC7, then TC1 to TC6. 2. Schema, generator, migration. 3. Repository, `createParty`, lookups. 4. TC8, TC9, README, AGENTS.

**Out of scope:** Party screens, a paged list, deactivate or edit, customer and subcontractor roles, identifiers, addresses, default currency, finance-core's parties (Q8). Variant lookups.
