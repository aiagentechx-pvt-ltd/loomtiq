-- Branch-owned outbox event rows. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'inventory', table: 'outbox_event', ownership: 'branch' })
-- from platform/tenancy.
alter table "inventory"."outbox_event" enable row level security;
--> statement-breakpoint
alter table "inventory"."outbox_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."outbox_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any ((select coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[]))::uuid[]));
