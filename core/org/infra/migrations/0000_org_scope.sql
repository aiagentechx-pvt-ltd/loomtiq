CREATE TABLE "org"."branch" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"legal_company" jsonb
);
--> statement-breakpoint
CREATE TABLE "org"."branch_setting" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org"."company" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"legal_company" jsonb
);
--> statement-breakpoint
CREATE TABLE "org"."company_setting" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "org"."branch" ADD CONSTRAINT "branch_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "org"."company"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."branch_setting" ADD CONSTRAINT "branch_setting_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "org"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."company_setting" ADD CONSTRAINT "company_setting_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "org"."company"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_tenant_code_uidx" ON "org"."branch" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "branch_tenant_company_idx" ON "org"."branch" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_setting_tenant_branch_code_uidx" ON "org"."branch_setting" USING btree ("tenant_id","branch_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "company_tenant_code_uidx" ON "org"."company" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "company_setting_tenant_company_code_uidx" ON "org"."company_setting" USING btree ("tenant_id","company_id","code");
--> statement-breakpoint
alter table "org"."company" enable row level security;
--> statement-breakpoint
alter table "org"."company" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."company"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "org"."branch" enable row level security;
--> statement-breakpoint
alter table "org"."branch" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."branch"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "org"."company_setting" enable row level security;
--> statement-breakpoint
alter table "org"."company_setting" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."company_setting"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "org"."branch_setting" enable row level security;
--> statement-breakpoint
alter table "org"."branch_setting" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."branch_setting"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and branch_id = any (coalesce(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[], array[]::uuid[])));