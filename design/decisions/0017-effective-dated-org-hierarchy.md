# ADR-0017: Effective-dated organisational hierarchy

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026. All six spike items passed; item 2 passed after a query rewrite (see Spike results) |
| Amends | [Technical plan](../technical-plan.md) D6 and D7 (tenancy and the org hierarchy) |
| Builds on | [ADR-0016](0016-foreign-keys-and-module-boundaries.md): references to organisation units are database foreign keys |

## Context

The organisation has levels: company, division, region zone, region, zone and branch, with cost centre as a dimension. Three things are required of them:

- every child has a valid parent;
- organisational changes are recorded with effective dates;
- a change never alters historical transactions.

Reports must still work for each level and for the whole tree.

A branch that holds a single, mutable `company_id` rewrites its history when it moves. Row-level security filters on company and branch, and scope assignments exist at corporate, company and branch level.

Three needs pull against each other:

1. **History stays put.** A document belongs to the division, region and zone that applied on its document date, even after a reorganisation.
2. **Scope is current.** A regional user sees the branches under their region today, and the database must enforce that with row-level security.
3. **Reads stay fast.** Lists and reports filter by any level on large tables, so a request can't walk the tree for every row.

## Decision

1. **One unit table and one link table.**
   - `org.unit` holds one row per unit: level, code (unique per tenant and level), name and status.
   - `org.unit_link` holds a child, its parent and a validity date range. An exclusion constraint allows one parent per child on any date.
   - Company and branch become units. Their own tables stay the source of their code, name and other attributes.
2. **Documents carry a hierarchy snapshot.**
   - Operational rows store `company_id` and `branch_id`, which row-level security already uses.
   - They also store `division_id`, `region_zone_id`, `region_id` and `zone_id`, resolved as of the document date when the document is saved.
   - Reports group on the snapshot and never re-resolve history.
3. **Scope resolves as of today.** The scope resolver turns a user's assignment into the set of branches under it today. Row-level security keeps filtering on company and branch IDs, so the policies don't change. A reorganisation changes a regional user's branch set from its effective date. "Today" is each branch's own business date in its time zone (root rule 4), so a branch is under exactly one region at any moment.
4. **Unused levels are hidden.** An unused level gets one hidden default unit, so every branch has a complete path. Level names are tenant settings.

## Spike checklist and results

| # | Question | Pass when | Result |
| --- | --- | --- | --- |
| 1 | Does the exclusion constraint reject two parents for one child on one date, including open-ended ranges? | Constraint tests pass for overlap, adjacency and open ranges | Passed. A GiST exclusion on `(tenant_id, child_id, daterange(valid_from, valid_to, '[)'))` rejects overlap and any later start against an open-ended link. Ranges are half-open, so a move on date D ends the old link on D and starts the new one on D. The `btree_gist` extension is created by the migration user |
| 2 | How fast is the as-of path for one branch, and the branch set for one region, at 5,000 units and 20 years of moves? | Both under 5 ms at the 95th percentile | Passed after a rewrite. See below |
| 3 | Can the scope resolver cache the branch set per user and invalidate it when a link changes? | A move becomes visible on the next request after its effective date, with no stale cache | Passed with no cache. The resolver reads the dated links on every call, so there is nothing to invalidate. A cache isn't recommended: it would be the one place a stale set could hide |
| 4 | Does row-level security on company and branch IDs alone meet every scope (corporate, regional, branch)? | The two-tenant suite and a regional-scope suite pass with the existing policies | Passed. A regional user reads the rows of the branches under the region and none outside it. An update outside the region changes no row and an insert outside it is rejected |
| 5 | Can the existing company and branch rows migrate to units without changing their IDs? | A forward-only migration keeps every existing reference valid | Passed. The migration turns each company and branch row into a unit with the same id and gives every company a hidden default path |
| 6 | What does a future-dated move do to documents saved before its date? | Nothing: their snapshot stays, proven by a test | Passed. Before the move date the path and branch set are unchanged, and the new parent applies from that date |

**Item 2 in detail.** The first implementation read one statement per step and missed the budget. The plans were already index scans, so the cost was statement count: about 2 ms of planning per statement under row-level security. The CTO office approved raw SQL for it. `infra/hierarchy.sql-escape.ts` holds the path and the branch set as one recursive, parameterised statement each. After the rewrite, on one machine with 5,000 units and about 100,000 links, both reads were under 5 ms at the 95th percentile. The old multi-statement code is kept in the tests, and an equivalence test proves both give the same answer for every unit and date. The numbers are indicative: they were measured on a different PostgreSQL major version from the one then targeted.

**Decisions taken for regional scope.**

- A regional assignment is `scope_assignment.level = 'unit'` with a `unit_id` that points at a division, region zone, region or zone. It has no foreign key, because the runner migrates `access` before `org`. The admin write checks the unit through a port that the org module fills: it exists, is not a hidden default, is of an allowed level, and is active on its business date. User classes: corporate, regional (a unit) and branch (a branch or a company).
- The resolver gives a unit assignment the branches under the unit, each judged on that branch's own business date today, keeping only active branches. It reads the branch set once per date in use across the tenant. Only branches of the unit's own company count.
- A regional user doesn't see the company screens. The branch list shows the region's branches. A unit with no branch today gets an empty scope: the user signs in, gets a menu, and sees no rows.
- The assignment itself is not dated. Moving a user to another region is a change of assignment. A reorganisation is a change of links.

**Decisions taken while building.**

- `unit_link` stores both levels, and composite foreign keys with a check allow only a parent exactly one level above.
- A link that ends on its own start date is an empty range. It records a placement replaced before it applied.

## Consequences

- The tables, the move screen with an effective date and the snapshot columns are built in the org module and `@loomtiq/db`. The snapshot columns are added by the first operational table, in its own migration, and every operational table after it carries them from its first migration.
- Cost centres map to units through their own dated table. A cost centre is a dimension, not a level.
- Regional scope assignments resolve through the link table.

## Alternatives considered

- **Versioned unit rows** (a new row for each change). It makes "what did this unit look like on a date" simple, but "which branches are under this region today" harder, and it repeats a unit's attributes on every move.
- **A materialised path or closure table** next to the link table. It reads faster and costs more to keep correct on future-dated moves.
- **Row-level security on every level.** Rejected, because the company and branch filter expresses every scope, and it would multiply policy predicates on every table.
