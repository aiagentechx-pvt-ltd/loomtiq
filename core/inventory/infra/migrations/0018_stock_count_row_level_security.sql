-- Branch-owned stock count rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table: '<table>', ownership: 'branch' })
-- from platform/tenancy.
alter table "inventory"."stock_count" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
--> statement-breakpoint
alter table "inventory"."stock_count_location" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_location" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_location"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
--> statement-breakpoint
alter table "inventory"."stock_count_item" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_item" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_item"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
--> statement-breakpoint
alter table "inventory"."stock_count_line" enable row level security;
--> statement-breakpoint
alter table "inventory"."stock_count_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."stock_count_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
