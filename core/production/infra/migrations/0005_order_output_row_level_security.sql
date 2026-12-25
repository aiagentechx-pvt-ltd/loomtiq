-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'production', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "production"."production_order_output" enable row level security;
--> statement-breakpoint
alter table "production"."production_order_output" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."production_order_output"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
alter table "production"."production_order_status_event" enable row level security;
--> statement-breakpoint
alter table "production"."production_order_status_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."production_order_status_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
