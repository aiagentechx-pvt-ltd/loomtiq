# Platform

Shared by every loomtiq host. No domain logic. Nx tag `product:platform`.

Projects are added when a product needs them. `db` is the Drizzle setup and migration runner. `iam` is the OIDC issuer. `tenancy` is session context and row-level security. `auth` is the OIDC client and permission catalogue. Roles stay in the product. `ui` is the shared theme and components. `audit` is the append-only field history. `testing` is the Postgres test harness. `write` is the single write path. `schema` is the schema-driven forms, grids and designers. Nothing here imports a product.
