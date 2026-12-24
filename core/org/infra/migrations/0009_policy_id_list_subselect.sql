-- The branch or company list of every policy moves into a subselect (#531). What a policy lets
-- through does not change. The statements after each drop are the output of
-- rowLevelSecuritySql({ schema: 'org', table, ownership: 'branch' or 'company' })
-- from platform/tenancy.
--
-- Changing a policy locks its table until this migration ends, so run it at a quiet time. Rather
-- than queue behind a long read and hold up everyone else, the migration gives up when a table
-- is not free within two seconds, and changes nothing; run it again.
set local lock_timeout = '2s';
--> statement-breakpoint
drop policy "tenant_isolation" on "org"."branch_setting";
--> statement-breakpoint
alter table "org"."branch_setting" enable row level security;
--> statement-breakpoint
alter table "org"."branch_setting" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."branch_setting"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
--> statement-breakpoint
drop policy "tenant_isolation" on "org"."company_setting";
--> statement-breakpoint
alter table "org"."company_setting" enable row level security;
--> statement-breakpoint
alter table "org"."company_setting" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."company_setting"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any ((select coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any ((select coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
