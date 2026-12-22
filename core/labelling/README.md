# labelling

Tier `core`. Postgres schema `labelling.*`. Nx tags: `tier:core`, `module:labelling`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/labelling`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

Decision: [ADR-0033](../../design/decisions/0033-label-printing.md). This part has the tables and the printer registry; printing and the screens come in later tasks.

## Glossary

| Term             | Meaning                                                                                                                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Printer          | A network label printer of one branch: name, IPv4 address, resolution (203, 300 or 600 dpi) and label size in millimetres. Table `labelling.printer`. The name is unique per branch.                                                                                                                                                                          |
| Print job        | One print request: the label kind, the printer, the copies and the `command_id`. Insert-only. Table `labelling.print_job`.                                                                                                                                                                                                                                    |
| Label            | One printed label of a job: the subject (kind and id, or no id) and the code as it was printed. Insert-only. Table `labelling.print_job_label`.                                                                                                                                                                                                               |
| Outcome          | One send attempt of a job: `sent`, `failed` or `unknown`, with its time. A job can have several. Insert-only. Table `labelling.print_job_outcome`.                                                                                                                                                                                                            |
| Reprint          | A job that repeats an earlier one: it names that job and carries a reason code from the pack's list. A first print has neither.                                                                                                                                                                                                                               |
| Allowed networks | The deployment's IPv4 ranges a printer address must sit in (`PRINT_ALLOWED_NETWORKS`, ADR-0033 D3). The host passes them as the `allowedNetworks` port; never tenant data, never a body field. Empty means printing is off.                                                                                                                                   |
| Printer registry | `savePrinterCommand` registers a printer of the active branch (no `printerId`), or changes or switches one off at the version read. The address is checked with `assertPrinterAddress` from `@loomtiq/print` on every save except a switch-off that keeps the stored address. `readPrinters` lists the active branch's printers by name, switched off or not. |
| Printer sender   | The `PrinterSender` port: sends one ZPL job to a printer. The host wires the guarded sender of `@loomtiq/print`. Declared here; printing uses it in a later task.                                                                                                                                                                                             |

## Routes

| Route                         | Key                      |
| ----------------------------- | ------------------------ |
| `GET /v1/labelling/printers`  | `labelling.printer.view` |
| `POST /v1/labelling/printers` | `labelling.printer.save` |

Both work at the caller's active branch. `LabellingModule.register({ databaseUrl, catalogue, resolver, ports: { allowedNetworks } })` wires them; the controller binds its own `WriteErrorFilter`.

## Troubleshooting

| Symptom                                                                           | Likely cause                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Insert refused with a unique violation on `printer_tenant_branch_name_lower_uidx` | A printer of this branch already has that name, in any letter case                                                                                                                                                                  |
| Insert refused with a unique violation on `print_job_tenant_command_uidx`         | The `command_id` was already used: a retry must return the stored job, not insert                                                                                                                                                   |
| Insert refused with `print_job_reprint_chk`                                       | A reprint has no reason code, or a first print has one                                                                                                                                                                              |
| Insert refused with `printer_host_chk`                                            | The address is not four numbers separated by dots; host names are not allowed                                                                                                                                                       |
| Update or delete of a job, label or outcome refused with 42501                    | The three log tables are insert-only: the app role has no UPDATE or DELETE on them (`migration.json`)                                                                                                                               |
| Save refused with `printer_address_not_allowed`                                   | The address is outside the allowed networks, or is loopback, link-local, `0/8` or from 224 up, which are refused even when listed. Switching the printer on again, or any change but a switch-off at the stored address, is checked |
| Save refused with `printing_not_configured`                                       | The host passes an empty list of allowed networks: set `PRINT_ALLOWED_NETWORKS` for the deployment. A printer can still be switched off at its stored address                                                                       |
| Save refused with `printer_not_found`                                             | The `printerId` is unknown, of another branch than the active one, or of another tenant                                                                                                                                             |
| Save refused with WRITE-003                                                       | The `expectedVersion` is not the stored one: someone changed the printer since it was read                                                                                                                                          |
| Save refused with WRITE-001 on `name`                                             | A printer of this branch already has that name, in any letter case                                                                                                                                                                  |
| Save refused with WRITE-001 on `expectedVersion`                                  | A version sent for a new printer, or none sent for an existing one                                                                                                                                                                  |
| Save or read refused with AUTH-006                                                | The caller has no active branch                                                                                                                                                                                                     |
