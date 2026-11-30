# ADR-0016: Foreign keys inside a module and to shared masters; checked references between peer modules

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026. **Amended 30 Nov 2026 by the CTO office (D30): decision 2 no longer applies across modules (see Amendment)** |
| Amends | [Technical plan](../technical-plan.md) D4 (database access), D6 (tenancy), D10 (write path) and D16 (master lifecycle) |

## Context

The technical plan says foreign keys never go in JSON (D14). It doesn't say whether a reference between tables is a database foreign key or a value the application checks.

Systems that left references to the application, without the tooling that makes that safe, collected orphan rows. A data-fix script, an import or a bug bypassed the service. Runbooks then had to find and delete orphans, and some rollbacks couldn't run because they would leave more. Systems that declared foreign keys found them in the way of emptying a database and of deleting rows to fix data.

Established ERPs take one of two approaches. Some declare a foreign key for every reference. Others declare none, and make that safe with a data dictionary, a write path nobody bypasses, delete rules run from the dictionary, and consistency and purge tools.

Three facts about loomtiq decide between them:

1. **Tenant isolation is enforced by the database** (D6). PostgreSQL checks a foreign key without applying row-level security. A key on `parent_id` alone therefore accepts another tenant's parent. A composite key, `(tenant_id, parent_id)` referencing `(tenant_id, id)`, makes a cross-tenant reference impossible. Application-only enforcement makes that a code check that must never be missed.
2. **History never changes** (principle 6, D16). Masters and posted documents are never deleted. The main cost of foreign keys, ordering and cascading deletes, mostly doesn't arise.
3. **loomtiq is a modular monolith with one schema per module** (D1, D4). A module may become its own service later. Its own tables move with it, so only references between modules would break.

## Decision

1. **Inside a module, every reference is a database foreign key.** Header to lines, line to schedule, and document to its own sub-records.
2. **References to shared masters are database foreign keys.** These masters are tenant, organisation unit, branch, item, party, unit of measure, currency and account. Every module uses them.
3. **Every foreign key between tenant tables is composite and includes `tenant_id`.**
   - Each tenant table has a unique key on `(tenant_id, id)`.
   - A reference is `FOREIGN KEY (tenant_id, x_id) REFERENCES t (tenant_id, id)`.
   - References to global reference data without a `tenant_id` use a plain key.
4. **Between peer business modules, a reference is a checked ID, not a foreign key.**
   - The column holds the ID. The write path (D10) checks it through the owning module's `index.ts`, reading under row-level security, so another tenant's row is never found.
   - Every such column is declared in a relation registry in `@loomtiq/db`: the column, the owning module and table, and the delete rule. The column also has `COMMENT ON COLUMN` naming the owner.
   - A consistency check reads the registry and reports orphan rows. It runs in CI against the integration database and nightly in production.
5. **References that can't have a foreign key are exempt by design.** These point at more than one table (audit `entity_id`, attachments, outbox, notifications), come from outside systems, or are the audit trail, which must never be blocked by a key. Each is declared in the registry as exempt, with the reason.
6. **Delete rules.**
   - The default is `ON DELETE RESTRICT`.
   - `ON DELETE CASCADE` is allowed only from a draft document to its own lines and sub-records inside the module.
   - Masters and posted documents are never deleted (D16). A wrong master is merged or deactivated. A wrong posted document is reversed.
7. **Corrections change rows in dependency order.** Foreign keys are checked on each statement. Drizzle can't declare deferrable keys, and hand-edited migrations are not used to add them. A correction runs as one support command in one transaction, in dependency order. If any step leaves a dangling reference the database rejects it and the whole correction rolls back.
8. **Foreign-key checks are never switched off.** No application or migration role may set `session_replication_role`. Data loads insert parents first. They never drop or disable keys.
9. **Resetting and purging data are platform tools, not manual SQL.**
   - `pnpm db:reset` drops the database and migrates it again, for development and test.
   - Tests run inside a transaction that is rolled back, or on a copy of a template database.
   - A platform tenant-purge job deletes one tenant's data in dependency order, taken from the foreign keys and the registry. It needs approval.
10. **Every reference column is accounted for.** A CI check fails when a column named `*_id` has neither a foreign key nor a registry entry (decision 4 or 5).

## Amendment, 30 Nov 2026 (D30)

**A reference to a shared master owned by another module is a checked ID, like a reference between peer modules (decision 4).** Decision 2 now holds only when the master's table is in the same module.

- **Why.** Each module migrates with its own role. That role has no `REFERENCES` grant on another module's schema, so a cross-schema foreign key can't be created. The code already follows this: `core/workforce/infra/schema.ts` stores the branch as a checked ID, and `platform/db/README.md` says "No cross-schema foreign keys". Building the grants, the migration ordering between modules and the registry first would delay every module. It would also couple their migrations, which is what decision 4 avoids between peers.
- **How a column is written.** The column holds the ID. The write path checks it through the owning module's `index.ts`, under row-level security. A doc comment on the schema column names the owning module and table, as `core/workforce` does.
- **Still required.** Foreign keys inside a module, composite with `tenant_id` (decisions 1 and 3), and the delete rules (decision 6).
- **Still to be built, as platform work.** The relation registry, the orphan-row consistency check and the `*_id` CI check (decisions 4, 5 and 10). Until they exist, the doc comment and the write-path check are the controls.
- **The consequence about migration order** (first bullet below) no longer applies.

## Consequences

- A module with a foreign key to a shared master in another module must migrate after that module. Each module's `migration.json` declares the modules it depends on, and the runner orders by them.
- PostgreSQL doesn't index the referencing column. Every foreign-key column gets an index, usually led by `tenant_id`. The CI check in decision 10 also checks this.
- If a module becomes its own service, its foreign keys to other modules' tables are dropped in one migration, and those columns move to the registry. Its internal keys stay.
- The relation registry, the consistency check, `db:reset` and the tenant-purge job are platform work in `@loomtiq/db` and `@loomtiq/testing`.
- A data fix that deletes rows needs approval from the CTO office, as raw SQL already does (root rule 5).

## Alternatives considered

- **No database foreign keys anywhere.** Rejected. It needs the full data dictionary, delete rules and consistency tooling up front, and it turns tenant safety into a code check that must never be missed. Adopting only the "no foreign keys" half, without that tooling, is what produced orphan rows elsewhere.
- **Foreign keys everywhere, including between peer modules.** Rejected. It couples the modules a later split would separate, and it makes each module's migrations depend on its peers.
- **Foreign keys only where a cross-tenant reference is possible.** Rejected: that is every reference between tenant tables, and the composite key that blocks it is the referential key.
- **Column comments instead of keys.** Rejected. A comment documents a reference but doesn't enforce it. Comments are kept for references between peer modules, beside the registry.
