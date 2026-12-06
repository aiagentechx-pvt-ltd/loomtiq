-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "purchasing"."goods_receipt_unloading_event" enable row level security;
--> statement-breakpoint
alter table "purchasing"."goods_receipt_unloading_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "purchasing"."goods_receipt_unloading_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
