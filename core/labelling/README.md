# labelling

Tier `core`. Postgres schema `labelling.*`. Nx tags: `tier:core`, `module:labelling`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/labelling`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

Decision: [ADR-0033](../../design/decisions/0033-label-printing.md). This part has the tables only; commands, routes and screens come in later tasks.

## Glossary

| Term      | Meaning                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Printer   | A network label printer of one branch: name, IPv4 address, resolution (203, 300 or 600 dpi) and label size in millimetres. Table `labelling.printer`. The name is unique per branch. |
| Print job | One print request: the label kind, the printer, the copies and the `command_id`. Insert-only. Table `labelling.print_job`.                                                           |
| Label     | One printed label of a job: the subject (kind and id, or no id) and the code as it was printed. Insert-only. Table `labelling.print_job_label`.                                      |
| Outcome   | One send attempt of a job: `sent`, `failed` or `unknown`, with its time. A job can have several. Insert-only. Table `labelling.print_job_outcome`.                                   |
| Reprint   | A job that repeats an earlier one: it names that job and carries a reason code from the pack's list. A first print has neither.                                                      |

## Troubleshooting

| Symptom                                                                           | Likely cause                                                                                          |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Insert refused with a unique violation on `printer_tenant_branch_name_lower_uidx` | A printer of this branch already has that name, in any letter case                                    |
| Insert refused with a unique violation on `print_job_tenant_command_uidx`         | The `command_id` was already used: a retry must return the stored job, not insert                     |
| Insert refused with `print_job_reprint_chk`                                       | A reprint has no reason code, or a first print has one                                                |
| Insert refused with `printer_host_chk`                                            | The address is not four numbers separated by dots; host names are not allowed                         |
| Update or delete of a job, label or outcome refused with 42501                    | The three log tables are insert-only: the app role has no UPDATE or DELETE on them (`migration.json`) |
