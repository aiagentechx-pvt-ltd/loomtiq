-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'shipping', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "shipping"."dispatch" enable row level security;
--> statement-breakpoint
alter table "shipping"."dispatch" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "shipping"."dispatch"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "shipping"."dispatch_line" enable row level security;
--> statement-breakpoint
alter table "shipping"."dispatch_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "shipping"."dispatch_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
