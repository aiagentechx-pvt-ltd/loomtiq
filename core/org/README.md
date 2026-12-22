# org

Tier `core`. Postgres schema `org.*`. Nx project `core-org`.

Other modules import only `index.ts` (`@loomtiq/org`). `orgScopeResolver` implements the `@loomtiq/tenancy` scope port over `org.branch.company_id` (technical plan D6).

| Assignment | Branch ids                                        | Company ids                  |
| ---------- | ------------------------------------------------- | ---------------------------- |
| Branch     | That branch                                       | The branch's current company |
| Company    | Every branch in the tenant with that `company_id` | That company                 |
| Corporate  | Every branch in the tenant                        | Every company in the tenant  |

A branch move updates `org.branch.company_id` only. Branch-owned rows keep `branch_id` and are not rewritten. The next resolve follows the new company.

## Ownership

The list is `domain/classification.ts`. Present tables use `rowLevelSecuritySql` from `@loomtiq/tenancy`.

| Table                 | Class                                                                                | Columns the policy reads  |
| --------------------- | ------------------------------------------------------------------------------------ | ------------------------- |
| `org.organisation`    | Client organisation (corporate). One row per tenant. Code and name unique per tenant | `tenant_id`               |
| `org.company`         | Corporate shared (scope root). Belongs to that organisation by `tenant_id`           | `tenant_id`               |
| `org.branch`          | Corporate shared (scope root). `company_id` is membership, not an ownership column   | `tenant_id`               |
| `org.company_setting` | Company-owned                                                                        | `tenant_id`, `company_id` |
| `org.branch_setting`  | Branch-owned                                                                         | `tenant_id`, `branch_id`  |

`org.company` and `org.branch` are readable for the whole tenant so the resolver can load them before branch and company lists exist. `readCompany` and `readBranch` still return not-found when the id is outside the session lists. Branch-owned reads are hidden by the policy itself.

Company-owned rows store `company_id` and do not store `branch_id`. Branch-owned rows store `branch_id` and do not store a company.

Legal-company details are one zod value, `legalCompanySchema` in `@loomtiq/contracts`, stored as `legal_company` on the company and the branch. Edits, branch moves, and setting writes go through `executeWrite`. `snapshotLegalCompany` copies the value for an issued document.

## Design notes

1. Company-owned ownership is `company_id uuid not null` and no `branch_id`, with the `company` policy helper. `org.branch.company_id` is the branch's membership, not that class.
2. The two scope roots use tenant RLS. The stock policy helper cannot both let the resolver read them and hide another company's branch. Supported reads apply the session lists and return not-found.
3. The legal-company value is one object. Registered name, registration no., tax no., and registered address are required. Export and customs codes are nullable and stay null on a company. Lengths are in `legalCompanyLimits`. The value is nullable jsonb. Empty optional strings become null. Unknown keys are dropped.
4. An issued document stores the object from `snapshotLegalCompany` (`source`, `sourceId`, `capturedAt`, `legalCompany`). No document table exists yet.
5. `org.company_setting` and `org.branch_setting` are the present company-owned and branch-owned tables (code, name, active). Warehouses, storage zones, racks, and bins stay planned and company-owned. Department, section, floor, line, and store are classified branch-owned and are not created.
6. Legal-company edits, branch moves, and company and branch setting writes go through `executeWrite`. A stale version is `WRITE-003` with `{ version, changedBy, changedAt, server }`, and the audit row is the change set the pipeline writes (`write_outcome` plus the changed fields). The branch id, the target company, and a setting's owner id are command arguments, because the pipeline strips organisation ids from the body. The body carries the version and the changed fields. Legal-company edits and company and branch setting writes have no HTTP route and use the pipeline's authenticated check. Branch move is the exception: the branch screen checks `master-data.branch.edit` before it calls `moveBranchToCompany`.
7. A move is allowed when the branch is in the session branch list and the target company is in the session company list. A single-company session cannot pick another company.
8. Inactive branches stay in the resolver sets. `active` defaults to true.
9. The resolver reads `org.company` and `org.branch` on every scoped transaction. There is no cache, so a move is visible on the next transaction. Id lists are sorted.
10. Corporate shared masters do not yet store a visibility restriction. Customers, dealers, suppliers, items, units, materials, grades, reason codes, and activities are classified organisation-level (`tenant`) and are not created here.
11. Organisation setup stores code and name only. There is no settings table.
12. Code is at most 40 characters: letters, digits, and hyphens. Name is at most 200. Both are trimmed and stored as entered. Uniqueness is per tenant: `unique (tenant_id, lower(code))` and `unique (tenant_id, lower(name))`. The lengths are provisional.
13. One organisation per tenant is `unique(tenant_id)`. Companies belong through that shared tenant. `org.company` has no `organisation_id`.
14. Organisation code and name are unique per tenant, ignoring case. Another tenant may use the same code or name.
15. Organisation admin is `master-data.organisation.save` (create) and `master-data.organisation.edit` (change) on a corporate assignment. Corporate with only view cannot edit the name. Company and branch assignments do not open the screen even with the permission. The nav link is `corporateOnly`. The group stays when another link in it is allowed.
16. The scope switcher reads the name from `GET /v1/master-data/organisation/label`. Its branch names and codes come from `GET /auth/branches`, and from `GET /v1/master-data/organisation/branch-labels` until that answers; the company label in the switcher stays generic.
17. The History button is hidden until the audit read side exists. The write pipeline still records the audit rows.
18. The Storybook example for the screen patterns is the organisation screen.
19. Display names on the organisation record are the sign-in email. The session has no person name.
20. Before the first save, `GET /v1/master-data/organisation` is `{ data: null }`. Create is `POST`. Update is `PATCH`. The URL has no id.
21. Company code and name are stored exactly as typed. Code uniqueness is case-insensitive (`unique (tenant_id, lower(code))`). The name is not unique, so two companies may share a name that differs only by case. Another tenant may reuse a code.
22. Company HTTP is list, create, edit, status, and where-used. There is no export. Audit rows are still written.
23. Deactivate counts active branches in this module. Any active branch is `WRITE-001`. The where-used lines are those branches. Warehouses are not counted here.
24. Branch move stays on `moveBranchToCompany`. The branch screen adds `POST /v1/master-data/organisation/branches/:code/move`, which checks `master-data.branch.edit` and corporate, shows a warning, and then calls that command.
25. A company assignment with view sees only its own companies. A branch assignment is denied on this screen even with the key. Writes require corporate and the save or edit key. Row "Edit" stays visible for a viewer; the form is read-only.
26. Branch code and name are stored exactly as typed. Code uniqueness is case-insensitive (`unique (tenant_id, lower(code))`). The name is not unique, so there is no `lower(name)` index. `org.branch.company_id` stays the only link and stays `NOT NULL`. Address is nullable and has no default, so seed rows stay null. Create and update require an address. Latitude and longitude are optional. Code is at most 40, name 200, and address 1000.
27. Export and customs codes stay on the shared legal-company value. They are optional on a branch and null when omitted. `snapshotLegalCompany` is unchanged. Deactivate does not ask where-used: this module has no branch dependents to count. Export is not on this screen. Create, update, status, and move audit rows store the branch id as `branchId`. The History button stays hidden. Corporate chooses the company on this page because the shell switcher selects a branch.
28. `listCompaniesWithActiveBranches(caller)` returns the active companies in the caller's scope (by code) and their active branches (by company code, then branch code) in one scoped transaction: two selects, one scope resolution, about seven statements however many branches there are. It is two selects and not a join, so a company with no branch still appears. `CompanyBranchOptions` is an org type, not a wire contract.

## Glossary

| Term               | Meaning                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch name record | `BranchNameRecord`: a branch's code, name, active flag and visible division, from `readBranchNames`. An org type, not a wire contract        |
| Visible division   | The first division above a branch that is not hidden and has a code and a name, on the branch's own business date. `null` when there is none |

## Troubleshooting

| Symptom                                                                                         | Cause                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readBranchNames` throws `ScopedRecordNotFoundError` for a branch that exists                   | The id is outside the caller's assignment or in another tenant. Org answers not-found for both                                                                                                                  |
| A branch shows no division                                                                      | The branch sits under a hidden default division, the division has no code or name, or its link starts after the branch's business date today                                                                    |
| A parent picker ends early, or `GET units/parent-options` refuses with WRITE-001 on `pageToken` | The page token is not one this read gave out (cut off, changed, or from another list). Start again without a token. A page has `pageSize` rows (50 unless asked), and `nextPageToken` is `null` on the last one |
