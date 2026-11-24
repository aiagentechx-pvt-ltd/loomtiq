# platform/settings

Scoped attribute groups (technical plan D31). One Postgres schema, `settings`, with `setting_value`: tenant-owned, forced row-level security, effective-dated (half-open date ranges, no overlap per scope, attribute and subject).

- **Groups** are declared in code with `defineGroup`: typed attributes (`boolean`, `integer`, `decimal` as a string, `text`, `enum`), a default and the levels each may be set at. The module that owns a setting declares its group. Platform names no level except `tenant`.
- **The resolver** (`readEffective`, `readAttributeValues`) walks from the tenant down to a unit. The nearest value wins and the default stands when none is set. A locked value wins over every level below it. Each attribute reports its origin: level, unit, record.
- **The hierarchy port** (`HierarchyPort`) gives the path of a unit on a date and the unit's business date. The product implements it. Platform never imports a product.
- **Writes** (`setSetting`, `clearSetting`) go through `executeWrite`. A caller reaches only the units inside their assignment (corporate: all, tenant included). A write below a lock is `WRITE-001` on the attribute. A later start ends the running value on that date. A value is never deleted: clear ends it.
- The tenant level stores the tenant id as its unit id, so the unique key has no null.
