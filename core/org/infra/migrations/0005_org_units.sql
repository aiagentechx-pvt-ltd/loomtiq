CREATE TABLE "org"."unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"level" text NOT NULL,
	"code" text,
	"name" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"active_from" date NOT NULL,
	"inactive_from" date,
	"default_for" uuid,
	CONSTRAINT "unit_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "unit_tenant_id_level_uk" UNIQUE("tenant_id","id","level"),
	CONSTRAINT "unit_level_chk" CHECK ("org"."unit"."level" in ('company', 'division', 'region_zone', 'region', 'zone', 'branch')),
	CONSTRAINT "unit_shape_chk" CHECK ((
        ("org"."unit"."level" in ('company', 'branch') and "org"."unit"."code" is null and "org"."unit"."name" is null and not "org"."unit"."hidden" and "org"."unit"."default_for" is null)
        or ("org"."unit"."level" not in ('company', 'branch') and "org"."unit"."hidden" and "org"."unit"."code" is null and "org"."unit"."default_for" is not null)
        or ("org"."unit"."level" not in ('company', 'branch') and not "org"."unit"."hidden" and "org"."unit"."code" is not null and "org"."unit"."name" is not null and "org"."unit"."default_for" is null)
      )),
	CONSTRAINT "unit_inactive_after_active_chk" CHECK ("org"."unit"."inactive_from" is null or "org"."unit"."inactive_from" >= "org"."unit"."active_from")
);
--> statement-breakpoint
CREATE TABLE "org"."unit_link" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"child_id" uuid NOT NULL,
	"child_level" text NOT NULL,
	"parent_id" uuid NOT NULL,
	"parent_level" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	CONSTRAINT "unit_link_levels_chk" CHECK (("org"."unit_link"."parent_level", "org"."unit_link"."child_level") in (
        ('company', 'division'),
        ('division', 'region_zone'),
        ('region_zone', 'region'),
        ('region', 'zone'),
        ('zone', 'branch')
      )),
	CONSTRAINT "unit_link_range_chk" CHECK ("org"."unit_link"."valid_to" is null or "org"."unit_link"."valid_to" >= "org"."unit_link"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "org"."unit_link" ADD CONSTRAINT "unit_link_child_fk" FOREIGN KEY ("tenant_id","child_id","child_level") REFERENCES "org"."unit"("tenant_id","id","level") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."unit_link" ADD CONSTRAINT "unit_link_parent_fk" FOREIGN KEY ("tenant_id","parent_id","parent_level") REFERENCES "org"."unit"("tenant_id","id","level") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "unit_tenant_default_for_uidx" ON "org"."unit" USING btree ("tenant_id","default_for") WHERE "org"."unit"."default_for" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "unit_tenant_level_code_lower_uidx" ON "org"."unit" USING btree ("tenant_id","level",lower("code")) WHERE "org"."unit"."code" is not null;--> statement-breakpoint
CREATE INDEX "unit_tenant_level_idx" ON "org"."unit" USING btree ("tenant_id","level");--> statement-breakpoint
CREATE INDEX "unit_link_tenant_child_idx" ON "org"."unit_link" USING btree ("tenant_id","child_id","valid_from");--> statement-breakpoint
CREATE INDEX "unit_link_tenant_parent_idx" ON "org"."unit_link" USING btree ("tenant_id","parent_id","valid_from");
--> statement-breakpoint
-- btree_gist supplies the uuid equality operator inside a GiST exclusion. The runner
-- applies each migration as the schema owner, which cannot create an extension, so
-- the statement runs as the migration user and the owner role resumes.
reset role;
--> statement-breakpoint
create extension if not exists btree_gist;
--> statement-breakpoint
set local role "org_owner";
--> statement-breakpoint
-- One parent per child on any date. Ranges are half-open, so a move effective on D
-- ends the old link on D and starts the new one on D without overlapping.
alter table "org"."unit_link" add constraint "unit_link_one_parent" exclude using gist (
  "tenant_id" with =,
  "child_id" with =,
  daterange("valid_from", "valid_to", '[)') with &&
);
--> statement-breakpoint
alter table "org"."unit" enable row level security;
--> statement-breakpoint
alter table "org"."unit" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."unit"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "org"."unit_link" enable row level security;
--> statement-breakpoint
alter table "org"."unit_link" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."unit_link"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
