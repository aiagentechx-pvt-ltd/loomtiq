-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'master_data', table: 'attribute_value', ownership: 'tenant' })
-- from platform/tenancy.
alter table "master_data"."attribute_value" enable row level security;
--> statement-breakpoint
alter table "master_data"."attribute_value" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "master_data"."attribute_value"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
