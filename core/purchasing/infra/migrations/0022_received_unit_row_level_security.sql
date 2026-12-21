-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "purchasing"."goods_receipt_pallet" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_pallet"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));

--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));

--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit_attribute" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_received_unit_attribute" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_received_unit_attribute"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));

--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet_closure" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_pallet_closure" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_pallet_closure"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
