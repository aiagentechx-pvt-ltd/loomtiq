-- Tenant-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'production', table, ownership: 'tenant' })
-- from platform/tenancy.
alter table "production"."recipe" enable row level security;
--> statement-breakpoint
alter table "production"."recipe" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."recipe"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "production"."recipe_version" enable row level security;
--> statement-breakpoint
alter table "production"."recipe_version" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."recipe_version"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "production"."recipe_line" enable row level security;
--> statement-breakpoint
alter table "production"."recipe_line" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."recipe_line"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "production"."recipe_output" enable row level security;
--> statement-breakpoint
alter table "production"."recipe_output" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "production"."recipe_output"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
