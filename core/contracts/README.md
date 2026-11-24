# loomtiq contracts

Zod schemas the api and the web app both import. No Nest and no Drizzle.

The response envelope lives in `@loomtiq/write/envelope`.

`legalCompanySchema` is the shared legal-company value on a company and a branch. `snapshotLegalCompany` copies it for an issued document. Org command bodies (`updateLegalCompany`, `moveBranch`, and the setting commands) live next to that value.
