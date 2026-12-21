-- Branch-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'labelling', table, ownership: 'branch' })
-- from platform/tenancy.
alter table "labelling"."print_job" enable row level security;
--> statement-breakpoint
alter table "labelling"."print_job" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "labelling"."print_job"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "labelling"."print_job_label" enable row level security;
--> statement-breakpoint
alter table "labelling"."print_job_label" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "labelling"."print_job_label"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "labelling"."print_job_outcome" enable row level security;
--> statement-breakpoint
alter table "labelling"."print_job_outcome" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "labelling"."print_job_outcome"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "labelling"."printer" enable row level security;
--> statement-breakpoint
alter table "labelling"."printer" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "labelling"."printer"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
