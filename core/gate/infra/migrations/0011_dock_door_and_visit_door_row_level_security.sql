-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'gate', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "gate"."gate_dock_door" enable row level security;
--> statement-breakpoint
alter table "gate"."gate_dock_door" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "gate"."gate_dock_door"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
alter table "gate"."gate_visit_door" enable row level security;
--> statement-breakpoint
alter table "gate"."gate_visit_door" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "gate"."gate_visit_door"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
