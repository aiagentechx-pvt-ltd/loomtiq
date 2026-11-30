-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'master_data', table, ownership: 'tenant' })
-- from platform/tenancy.
alter table "master_data"."item" enable row level security;
--> statement-breakpoint
alter table "master_data"."item" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "master_data"."item"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "master_data"."item_variant" enable row level security;
--> statement-breakpoint
alter table "master_data"."item_variant" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "master_data"."item_variant"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
