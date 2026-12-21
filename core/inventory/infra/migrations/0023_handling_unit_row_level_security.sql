alter table "inventory"."handling_unit" enable row level security;
--> statement-breakpoint
alter table "inventory"."handling_unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."handling_unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);