-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'inspection_request', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."inspection_request" enable row level security;
--> statement-breakpoint
alter table "quality"."inspection_request" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."inspection_request"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'quality', table: 'disposition', ownership: 'branch' })
-- from platform/tenancy.
alter table "quality"."disposition" enable row level security;
--> statement-breakpoint
alter table "quality"."disposition" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "quality"."disposition"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
