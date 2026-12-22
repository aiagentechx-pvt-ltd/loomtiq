-- Branch-owned place rule rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table: 'place_rule', ownership: 'branch' })
-- from platform/tenancy.
alter table "inventory"."place_rule" enable row level security;
--> statement-breakpoint
alter table "inventory"."place_rule" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."place_rule"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));
