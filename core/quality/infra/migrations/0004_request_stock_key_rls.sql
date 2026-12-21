-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'inspection_request_stock_key', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."inspection_request_stock_key" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_request_stock_key" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_request_stock_key"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
