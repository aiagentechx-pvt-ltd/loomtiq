CREATE TABLE "access"."app_user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"email" text NOT NULL,
	"active_level" text,
	"active_branch_id" uuid,
	"active_company_id" uuid,
	CONSTRAINT "app_user_active_scope" CHECK ((
        ("access"."app_user"."active_level" is null and "access"."app_user"."active_branch_id" is null and "access"."app_user"."active_company_id" is null)
        or ("access"."app_user"."active_level" = 'branch' and "access"."app_user"."active_branch_id" is not null and "access"."app_user"."active_company_id" is null)
        or ("access"."app_user"."active_level" = 'company' and "access"."app_user"."active_company_id" is not null)
        or ("access"."app_user"."active_level" = 'corporate' and "access"."app_user"."active_company_id" is null)
      ))
);
--> statement-breakpoint
CREATE TABLE "access"."browser_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"user_id" uuid NOT NULL,
	"refresh_token_seal" text NOT NULL,
	"id_token_seal" text NOT NULL,
	"access_expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "access"."role" (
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
CREATE TABLE "access"."role_permission" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"role_id" uuid NOT NULL,
	"permission_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "access"."scope_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"level" text NOT NULL,
	"branch_id" uuid,
	"company_id" uuid,
	CONSTRAINT "scope_assignment_level" CHECK ((
        ("access"."scope_assignment"."level" = 'branch' and "access"."scope_assignment"."branch_id" is not null and "access"."scope_assignment"."company_id" is null)
        or ("access"."scope_assignment"."level" = 'company' and "access"."scope_assignment"."company_id" is not null and "access"."scope_assignment"."branch_id" is null)
        or ("access"."scope_assignment"."level" = 'corporate' and "access"."scope_assignment"."branch_id" is null and "access"."scope_assignment"."company_id" is null)
      ))
);
--> statement-breakpoint
ALTER TABLE "access"."browser_session" ADD CONSTRAINT "browser_session_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."role_permission" ADD CONSTRAINT "role_permission_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "access"."role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."scope_assignment" ADD CONSTRAINT "scope_assignment_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."app_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."scope_assignment" ADD CONSTRAINT "scope_assignment_role_id_role_id_fk" FOREIGN KEY ("role_id") REFERENCES "access"."role"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_user_tenant_id_uidx" ON "access"."app_user" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "app_user_tenant_email_uidx" ON "access"."app_user" USING btree ("tenant_id","email");--> statement-breakpoint
CREATE INDEX "browser_session_tenant_user_idx" ON "access"."browser_session" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "role_tenant_code_uidx" ON "access"."role" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "role_permission_grant_uidx" ON "access"."role_permission" USING btree ("tenant_id","role_id","permission_key");--> statement-breakpoint
CREATE UNIQUE INDEX "scope_assignment_branch_uidx" ON "access"."scope_assignment" USING btree ("tenant_id","user_id","branch_id") WHERE "access"."scope_assignment"."level" = 'branch';--> statement-breakpoint
CREATE UNIQUE INDEX "scope_assignment_company_uidx" ON "access"."scope_assignment" USING btree ("tenant_id","user_id","company_id") WHERE "access"."scope_assignment"."level" = 'company';--> statement-breakpoint
CREATE UNIQUE INDEX "scope_assignment_corporate_uidx" ON "access"."scope_assignment" USING btree ("tenant_id","user_id") WHERE "access"."scope_assignment"."level" = 'corporate';
--> statement-breakpoint
alter table "access"."app_user" enable row level security;
--> statement-breakpoint
alter table "access"."app_user" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."app_user"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "access"."role" enable row level security;
--> statement-breakpoint
alter table "access"."role" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."role"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "access"."role_permission" enable row level security;
--> statement-breakpoint
alter table "access"."role_permission" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."role_permission"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "access"."scope_assignment" enable row level security;
--> statement-breakpoint
alter table "access"."scope_assignment" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."scope_assignment"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "access"."browser_session" enable row level security;
--> statement-breakpoint
alter table "access"."browser_session" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."browser_session"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
