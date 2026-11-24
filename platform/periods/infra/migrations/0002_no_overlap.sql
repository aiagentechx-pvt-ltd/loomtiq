-- btree_gist supplies the equality operator for uuid inside a GiST exclusion.
-- The runner applies each migration as the schema owner, which cannot create an
-- extension, so the statement runs as the migration user and the owner role resumes.
reset role;
--> statement-breakpoint
create extension if not exists btree_gist;
--> statement-breakpoint
set local role "periods_owner";
--> statement-breakpoint
alter table "periods"."fiscal_period" add constraint "fiscal_period_no_overlap" exclude using gist (
  "tenant_id" with =,
  "company_id" with =,
  daterange("starts_on", "ends_on", '[]') with &&
) where ("period_kind" = 'regular');
--> statement-breakpoint
alter table "periods"."fiscal_year" add constraint "fiscal_year_no_overlap" exclude using gist (
  "tenant_id" with =,
  "company_id" with =,
  daterange("starts_on", "ends_on", '[]') with &&
);
