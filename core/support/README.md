# support

Tier `core`. Postgres schema `support.*`. Nx tags: `product:loomtiq`, `module:support`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/support`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Support desk tickets

Tables: `support.ticket`, `support.ticket_history` (one row per status, only ever added) and `support.ticket_counter` (the last number of each `TKT<yy>/<branch code>` series). All three are tenant-owned with forced row-level security. Who sees which ticket is the application's check, not the database's: `mine` is the caller's own tickets, and `support.desk.view` widens it.

- Every write goes through `executeWrite`. Raising a ticket attaches the uploads with `attachToRecord` in the same write.
- Attachments are read back through `openRecordAttachment` after the ticket's own access check. Local storage is read by the API; cloud storage gets a 60-second redirect.
- The module imports `@loomtiq/org` only to read the branch code for the number.
- The host passes the storage the files module uses (`SupportModule.register`), so downloads read the same files.
