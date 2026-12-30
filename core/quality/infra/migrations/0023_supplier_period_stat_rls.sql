-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'supplier_period_stat', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."supplier_period_stat" enable row level security;
--> statement-breakpoint
alter table "quality"."supplier_period_stat" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."supplier_period_stat"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'supplier_period_event', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."supplier_period_event" enable row level security;
--> statement-breakpoint
alter table "quality"."supplier_period_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."supplier_period_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
