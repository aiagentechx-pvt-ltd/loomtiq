-- Branch-owned ledger rows and tenant-owned tracking policy. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table: '<table>', ownership: 'branch'|'tenant' })
-- from platform/tenancy.
alter table "inventory"."movement" enable row level security;
--> statement-breakpoint
alter table "inventory"."movement" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."movement"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "inventory"."movement_line" enable row level security;
--> statement-breakpoint
alter table "inventory"."movement_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."movement_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "inventory"."tracking_policy" enable row level security;
--> statement-breakpoint
alter table "inventory"."tracking_policy" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."tracking_policy"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
