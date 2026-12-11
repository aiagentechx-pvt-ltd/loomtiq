-- Branch-owned reservation rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table: 'reservation', ownership: 'branch' })
-- from platform/tenancy.
alter table "inventory"."reservation" enable row level security;
--> statement-breakpoint
alter table "inventory"."reservation" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."reservation"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
