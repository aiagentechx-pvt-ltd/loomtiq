-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'gate', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "gate"."gate_stop" enable row level security;
--> statement-breakpoint
alter table "gate"."gate_stop" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "gate"."gate_stop"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
alter table "gate"."gate_stop_expected_receipt" enable row level security;
--> statement-breakpoint
alter table "gate"."gate_stop_expected_receipt" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "gate"."gate_stop_expected_receipt"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
alter table "gate"."gate_stop_photo" enable row level security;
--> statement-breakpoint
alter table "gate"."gate_stop_photo" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "gate"."gate_stop_photo"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
