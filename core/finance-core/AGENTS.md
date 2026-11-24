# finance-core

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `finance_core` is configured in `infra/`. Add tables with a reviewed migration.

Account groups, ledgers (general and control) and parties (creditor, debtor, associate) for the minimal finance core. Postings, vouchers and balances are not here: they come with finance in R6. Cost centres stay in `org`.

- **Company-owned.** Every table has `company_id` and company row-level security. Whether the chart of accounts is shared across companies is technical plan Q14; a shared chart would add a tenant-level owner and leave the API shapes alone.
- **Codes are rules, not strings in code paths.** `domain/code-rules.ts` holds every code scheme, including the ones no route stores yet (job worker, employee, the two advances, group company). Each has a named test in `tests/code-rules.spec.ts`. Serials come from `@loomtiq/numbering` through `nextCode` in `application/shared.ts`: one series per company and group for ledgers, one per company and type for parties. The group number is typed by the user and only validated.
- **Classification is stored, never read back from a code.** A group's classification and type are columns. A ledger's classification comes from its group.
- **Customer and vendor.** The requirements have no scheme for them. A customer is a debtor. A vendor and a property owner are a creditor or an associate (`vendorPartyTypes`, `propertyOwnerPartyTypes`). Do not add a `V` scheme.
- **Inactivation only.** No function deletes a row, and a test keeps it so. The status routes use two commands, because `command.whereUsed` runs on every write of a command: inactivating runs the providers, activating does not. `application/where-used.ts` exports this module's providers, and the api host registers them on its `WhereUsedRegistry`. Other modules register their own providers for `finance-core.ledger` and `finance-core.party`.
- **Lookups** (`application/lookups.ts`) need sign-in only, return active rows, and filter and page in SQL. A page of 200 is the most a caller may ask for.
- Lists are paged in SQL (`limit` and `offset` with a separate `count`). Do not filter a list in memory.
