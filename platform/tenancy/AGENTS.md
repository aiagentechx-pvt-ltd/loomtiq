# platform/tenancy

Session context and row-level security. No org tables and no product domain. The scope resolver is a port; the org module implements it over `org.branch.company_id`. Do not add a bypass role or a PgBouncer test here.

Raw SQL stays in `*.sql-escape.ts`.
