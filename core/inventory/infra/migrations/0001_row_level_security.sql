-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table, ownership: 'tenant' })
-- from platform/tenancy.
alter table "inventory"."item_copy" enable row level security;
--> statement-breakpoint
alter table "inventory"."item_copy" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."item_copy"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "inventory"."item_variant_copy" enable row level security;
--> statement-breakpoint
alter table "inventory"."item_variant_copy" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."item_variant_copy"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
