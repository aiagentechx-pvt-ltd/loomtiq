-- The branch or company list of every policy moves into a subselect (#531). What a policy lets
-- through does not change. The statements after each drop are the output of
-- rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' })
-- from platform/tenancy.
--
-- Changing a policy locks its table until this migration ends, so run it at a quiet time. Rather
-- than queue behind a long read and hold up everyone else, the migration gives up when a table
-- is not free within two seconds, and changes nothing; run it again.
set local lock_timeout = '2s';
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."expected_receipt";
--> statement-breakpoint
alter table "purchasing"."expected_receipt" enable row level security;
--> statement-breakpoint
alter table "purchasing"."expected_receipt" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."expected_receipt"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."expected_receipt_line";
--> statement-breakpoint
alter table "purchasing"."expected_receipt_line" enable row level security;
--> statement-breakpoint
alter table "purchasing"."expected_receipt_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."expected_receipt_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."expected_receipt_unit";
--> statement-breakpoint
alter table "purchasing"."expected_receipt_unit" enable row level security;
--> statement-breakpoint
alter table "purchasing"."expected_receipt_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."expected_receipt_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."expected_receipt_unit_attribute";
--> statement-breakpoint
alter table "purchasing"."expected_receipt_unit_attribute" enable row level security;
--> statement-breakpoint
alter table "purchasing"."expected_receipt_unit_attribute" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."expected_receipt_unit_attribute"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."gate_pass";
--> statement-breakpoint
alter table "purchasing"."gate_pass" enable row level security;
--> statement-breakpoint
alter table "purchasing"."gate_pass" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."gate_pass"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt";
--> statement-breakpoint
alter table "purchasing"."goods_receipt" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_discrepancy";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_discrepancy" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_discrepancy" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_discrepancy"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_discrepancy_photo";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_discrepancy_photo" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_discrepancy_photo" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_discrepancy_photo"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_line";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_line" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_package_weight";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_package_weight" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_package_weight" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_package_weight"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_pallet";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_pallet"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_pallet_closure";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet_closure" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet_closure" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_pallet_closure"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit_attribute";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit_attribute" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit_attribute" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit_attribute"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_unloading_event";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_unloading_event" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_unloading_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_unloading_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."goods_receipt_waiting_charge";
--> statement-breakpoint
alter table "purchasing"."goods_receipt_waiting_charge" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_waiting_charge" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_waiting_charge"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."purchase_order";
--> statement-breakpoint
alter table "purchasing"."purchase_order" enable row level security;
--> statement-breakpoint
alter table "purchasing"."purchase_order" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."purchase_order"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."purchase_order_line";
--> statement-breakpoint
alter table "purchasing"."purchase_order_line" enable row level security;
--> statement-breakpoint
alter table "purchasing"."purchase_order_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."purchase_order_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "purchasing"."supplier_waiting_terms";
--> statement-breakpoint
alter table "purchasing"."supplier_waiting_terms" enable row level security;
--> statement-breakpoint
alter table "purchasing"."supplier_waiting_terms" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."supplier_waiting_terms"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
