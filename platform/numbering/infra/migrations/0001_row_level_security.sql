-- Company-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ ownership: 'company' }) from platform/tenancy.
alter table "numbering"."number_series" enable row level security;
--> statement-breakpoint
alter table "numbering"."number_series" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "numbering"."number_series"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])));
