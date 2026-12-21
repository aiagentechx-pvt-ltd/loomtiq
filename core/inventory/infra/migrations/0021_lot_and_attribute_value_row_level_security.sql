alter table "inventory"."lot" enable row level security;
--> statement-breakpoint
alter table "inventory"."lot" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."lot"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "inventory"."attribute_value" enable row level security;
--> statement-breakpoint
alter table "inventory"."attribute_value" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "inventory"."attribute_value"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
