-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'master_data', table: 'party', ownership: 'tenant' })
-- from platform/tenancy.
alter table "master_data"."party" enable row level security;
--> statement-breakpoint
alter table "master_data"."party" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "master_data"."party"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
