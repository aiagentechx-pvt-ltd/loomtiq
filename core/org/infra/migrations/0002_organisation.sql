CREATE TABLE "org"."organisation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "organisation_tenant_uidx" ON "org"."organisation" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organisation_code_uidx" ON "org"."organisation" USING btree (lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "organisation_name_uidx" ON "org"."organisation" USING btree (lower("name"));
--> statement-breakpoint
alter table "org"."organisation" enable row level security;
--> statement-breakpoint
alter table "org"."organisation" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."organisation"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);