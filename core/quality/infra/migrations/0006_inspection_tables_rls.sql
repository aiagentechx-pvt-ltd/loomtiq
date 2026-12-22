-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'inspection', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."inspection" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'inspection_unit', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."inspection_unit" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'characteristic_result', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."characteristic_result" enable row level security;
--> statement-breakpoint
alter table "quality"."characteristic_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."characteristic_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'defect_record', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."defect_record" enable row level security;
--> statement-breakpoint
alter table "quality"."defect_record" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."defect_record"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'result_void', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."result_void" enable row level security;
--> statement-breakpoint
alter table "quality"."result_void" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."result_void"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));