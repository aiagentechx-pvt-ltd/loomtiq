-- btree_gist supplies the uuid and text equality operators inside a GiST exclusion. The runner
-- applies each migration as the schema owner, which cannot create an extension, so the statement
-- runs as the migration user and the owner role resumes (the same as org migration 0005).
reset role;
--> statement-breakpoint
create extension if not exists btree_gist;
--> statement-breakpoint
set local role "settings_owner";
--> statement-breakpoint
-- A value cannot overlap itself: one value per tenant, group, attribute, subject and scope on any
-- date. Ranges are half-open, so a value ended on D and its successor starting on D do not overlap.
alter table "settings"."setting_value" add constraint "setting_value_no_overlap" exclude using gist (
  "tenant_id" with =,
  "group_key" with =,
  "attribute_key" with =,
  "subject_key" with =,
  "scope_unit_id" with =,
  daterange("valid_from", "valid_to", '[)') with &&
);
--> statement-breakpoint
-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ ownership: 'tenant' }) from platform/tenancy.
alter table "settings"."setting_value" enable row level security;
--> statement-breakpoint
alter table "settings"."setting_value" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "settings"."setting_value"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
