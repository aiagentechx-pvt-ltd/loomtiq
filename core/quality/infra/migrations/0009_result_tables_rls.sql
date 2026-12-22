-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'unit_result', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."unit_result" enable row level security;
--> statement-breakpoint
alter table "quality"."unit_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."unit_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'lot_result', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."lot_result" enable row level security;
--> statement-breakpoint
alter table "quality"."lot_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."lot_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'result_measure', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."result_measure" enable row level security;
--> statement-breakpoint
alter table "quality"."result_measure" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."result_measure"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'disposition_line', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."disposition_line" enable row level security;
--> statement-breakpoint
alter table "quality"."disposition_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."disposition_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));