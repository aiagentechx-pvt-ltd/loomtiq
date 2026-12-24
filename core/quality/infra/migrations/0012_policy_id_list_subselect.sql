-- The branch or company list of every policy moves into a subselect (#531). What a policy lets
-- through does not change. The statements after each drop are the output of
-- rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' })
-- from platform/tenancy.
--
-- Changing a policy locks its table until this migration ends, so run it at a quiet time. Rather
-- than queue behind a long read and hold up everyone else, the migration gives up when a table
-- is not free within two seconds, and changes nothing; run it again.
set local lock_timeout = '2s';
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."characteristic_result";
--> statement-breakpoint
alter table "quality"."characteristic_result" enable row level security;
--> statement-breakpoint
alter table "quality"."characteristic_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."characteristic_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."defect_record";
--> statement-breakpoint
alter table "quality"."defect_record" enable row level security;
--> statement-breakpoint
alter table "quality"."defect_record" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."defect_record"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."disposition";
--> statement-breakpoint
alter table "quality"."disposition" enable row level security;
--> statement-breakpoint
alter table "quality"."disposition" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."disposition"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."disposition_line";
--> statement-breakpoint
alter table "quality"."disposition_line" enable row level security;
--> statement-breakpoint
alter table "quality"."disposition_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."disposition_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."inspection";
--> statement-breakpoint
alter table "quality"."inspection" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."inspection_request";
--> statement-breakpoint
alter table "quality"."inspection_request" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_request" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_request"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."inspection_request_stock_key";
--> statement-breakpoint
alter table "quality"."inspection_request_stock_key" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_request_stock_key" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_request_stock_key"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."inspection_unit";
--> statement-breakpoint
alter table "quality"."inspection_unit" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."lot_result";
--> statement-breakpoint
alter table "quality"."lot_result" enable row level security;
--> statement-breakpoint
alter table "quality"."lot_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."lot_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."receipt_result";
--> statement-breakpoint
alter table "quality"."receipt_result" enable row level security;
--> statement-breakpoint
alter table "quality"."receipt_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."receipt_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."result_measure";
--> statement-breakpoint
alter table "quality"."result_measure" enable row level security;
--> statement-breakpoint
alter table "quality"."result_measure" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."result_measure"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."result_void";
--> statement-breakpoint
alter table "quality"."result_void" enable row level security;
--> statement-breakpoint
alter table "quality"."result_void" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."result_void"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "quality"."unit_result";
--> statement-breakpoint
alter table "quality"."unit_result" enable row level security;
--> statement-breakpoint
alter table "quality"."unit_result" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."unit_result"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
