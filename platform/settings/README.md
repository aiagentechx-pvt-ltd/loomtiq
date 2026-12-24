# platform/settings

Scoped attribute groups (technical plan D31). One Postgres schema, `settings`, with `setting_value`: tenant-owned, forced row-level security, effective-dated (half-open date ranges, no overlap per scope, attribute and subject).

- **Groups** are declared in code with `defineGroup`: typed attributes (`boolean`, `integer`, `decimal` as a string, `decimals`, `text`, `enum`), a default and the levels each may be set at. The module that owns a setting declares its group. Decimals that are only right together, such as a lower and an upper limit, are one `decimals` attribute, so they are saved, cleared and audited as one value. A group may name its own `editPermission`, and `refuse` holds the owner's own rules for a value and its subject. Platform names no level except `tenant`.
- **The resolver** (`readEffective`, `readAttributeValues`) walks from the tenant down to a unit. The nearest value wins and the default stands when none is set. A locked value wins over every level below it. Each attribute reports its origin: level, unit, record.
- **The hierarchy port** (`HierarchyPort`) gives the path of a unit on a date and the unit's business date. The product implements it. Platform never imports a product.
- **Inside a command** `resolveSettings(tx, …)` gives a unit's values on its business date in the caller's transaction. It does not check the user's right to read the levels above, so a command may act by the result but not show it as settings.
- **Writes** (`setSetting`, `clearSetting`) go through `executeCommand`, so each carries a `commandId` and a retry replays. A caller reaches only the units inside their assignment (corporate: all, tenant included). A write below a lock is `WRITE-001` on the attribute. A set value applies from its start until a later one: it ends the running value on that date and drops an end planned for it. A value is never deleted: clear ends it. A value cleared on the day it starts never applied and is skipped.
- **Versions** of one attribute, subject and scope only rise, also across rows, so a version read before a change never matches again. A stale one is `WRITE-003`.
- `planned` in the effective read is the last value that starts later. No new value can start before it; clear it on its start date first.
- The tenant level stores the tenant id as its unit id, so the unique key has no null.
