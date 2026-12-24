-- The branch or company list of every policy moves into a subselect (#531). What a policy lets
-- through does not change. The statements after each drop are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table, ownership: 'branch' })
-- from platform/tenancy.
--
-- Changing a policy locks its table until this migration ends, so run it at a quiet time. Rather
-- than queue behind a long read and hold up everyone else, the migration gives up when a table
-- is not free within two seconds, and changes nothing; run it again.
set local lock_timeout = '2s';
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."balance";
--> statement-breakpoint
alter table "inventory"."balance" enable row level security;
--> statement-breakpoint
alter table "inventory"."balance" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."balance"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."location";
--> statement-breakpoint
alter table "inventory"."location" enable row level security;
--> statement-breakpoint
alter table "inventory"."location" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."location"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."material_request";
--> statement-breakpoint
alter table "inventory"."material_request" enable row level security;
--> statement-breakpoint
alter table "inventory"."material_request" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."material_request"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."material_request_line";
--> statement-breakpoint
alter table "inventory"."material_request_line" enable row level security;
--> statement-breakpoint
alter table "inventory"."material_request_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."material_request_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."movement";
--> statement-breakpoint
alter table "inventory"."movement" enable row level security;
--> statement-breakpoint
alter table "inventory"."movement" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."movement"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."movement_line";
--> statement-breakpoint
alter table "inventory"."movement_line" enable row level security;
--> statement-breakpoint
alter table "inventory"."movement_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."movement_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."place_rule";
--> statement-breakpoint
alter table "inventory"."place_rule" enable row level security;
--> statement-breakpoint
alter table "inventory"."place_rule" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."place_rule"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."reservation";
--> statement-breakpoint
alter table "inventory"."reservation" enable row level security;
--> statement-breakpoint
alter table "inventory"."reservation" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."reservation"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."stock_count";
--> statement-breakpoint
alter table "inventory"."stock_count" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."stock_count_item";
--> statement-breakpoint
alter table "inventory"."stock_count_item" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_item" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_item"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."stock_count_line";
--> statement-breakpoint
alter table "inventory"."stock_count_line" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."stock_count_location";
--> statement-breakpoint
alter table "inventory"."stock_count_location" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_location" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_location"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "inventory"."stock_key";
--> statement-breakpoint
alter table "inventory"."stock_key" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_key" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_key"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
