-- Policy statements are the output of
-- rowLevelSecuritySql({ schema: 'rules', table: 'rule_decision', ownership: 'tenant' }) from platform/tenancy.
alter table "rules"."rule_decision" enable row level security;
--> statement-breakpoint
alter table "rules"."rule_decision" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "rules"."rule_decision"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
