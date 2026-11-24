-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ ownership: 'tenant' }) from platform/tenancy.
alter table "entitlement"."entitlement" enable row level security;
--> statement-breakpoint
alter table "entitlement"."entitlement" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "entitlement"."entitlement"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "entitlement"."allocation" enable row level security;
--> statement-breakpoint
alter table "entitlement"."allocation" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "entitlement"."allocation"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
