-- Append-only guard. The policy statements are the output of
-- rowLevelSecuritySql({ schema: 'audit', table: 'audit_entry', ownership: 'tenant' })
-- from platform/tenancy. branch_id may be null because the table is tenant-owned.
create function "audit"."reject_audit_mutation"()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit rows are append-only' using errcode = '55000';
end;
$$;
--> statement-breakpoint
create trigger "audit_entry_append_only"
before update or delete on "audit"."audit_entry"
for each row
execute function "audit"."reject_audit_mutation"();
--> statement-breakpoint
create trigger "audit_entry_append_only_truncate"
before truncate on "audit"."audit_entry"
for each statement
execute function "audit"."reject_audit_mutation"();
--> statement-breakpoint
grant execute on function "audit"."reject_audit_mutation"() to "loomtiq_app";
--> statement-breakpoint
alter table "audit"."audit_entry" enable row level security;
--> statement-breakpoint
alter table "audit"."audit_entry" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "audit"."audit_entry"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
