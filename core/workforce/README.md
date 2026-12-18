# workforce

Tier `core`. Postgres schema `workforce.*`. Nx tags: `product:loomtiq`, `module:workforce`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/workforce`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Employees and ERP sign-in

Once a tenant has any employee, the access module refuses every sign-in code that is not an active employee's. A tenant with no employees at all is not checked. So create the administrators' employee records first, before or together with anyone else's: otherwise the first employee you add locks out every administrator who is not one. In development, the seeded login (`IAM_SEED_LOGIN_ID`, `EMP-0001` by default) is such an administrator: add an employee with that code before adding others.

When an employee becomes inactive, the change is written to `workforce.employment_event`. The api host's exit consumer reads it, blocks the ERP user and disables the IAM login (see `products/loomtiq/apps/api/AGENTS.md`). Making the employee active again re-enables nothing: an administrator reactivates the user.

## Troubleshooting

| Symptom                                                       | Cause                                                                                                                                                                                                                        |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A company or branch is missing from the employee form options | The options list only active companies and active branches inside the caller's scope, read once through org's `listCompaniesWithActiveBranches`. Check that the company and branch are active and in the caller's assignment |
