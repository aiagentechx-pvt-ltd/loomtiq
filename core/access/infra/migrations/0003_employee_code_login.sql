CREATE TABLE "access"."password_issue" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"checked_by" text NOT NULL,
	"check_method" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "password_issue_reason" CHECK ("access"."password_issue"."reason" in ('first', 'reset'))
);
--> statement-breakpoint
ALTER TABLE "access"."app_user" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "employee_code" text;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "employee_code_key" text;--> statement-breakpoint
-- No users are live. Any row that exists is development data: it takes its id as a placeholder
-- code, and the cutover re-creates the logins with real employee codes.
-- The runner is the schema owner with no tenant set, so the forced policy would hide every row from
-- the backfill. The force is lifted for this transaction only (ALTER TABLE holds its lock until commit).
ALTER TABLE "access"."app_user" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "access"."app_user" SET "employee_code" = "id"::text WHERE "employee_code" IS NULL;--> statement-breakpoint
UPDATE "access"."app_user" SET "employee_code_key" = lower("employee_code");--> statement-breakpoint
ALTER TABLE "access"."app_user" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "access"."app_user" ALTER COLUMN "employee_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."app_user" ALTER COLUMN "employee_code_key" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."password_issue" ADD CONSTRAINT "password_issue_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "password_issue_tenant_user_idx" ON "access"."password_issue" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "app_user_tenant_employee_code_key_uidx" ON "access"."app_user" USING btree ("tenant_id","employee_code_key");
--> statement-breakpoint
alter table "access"."password_issue" enable row level security;
--> statement-breakpoint
alter table "access"."password_issue" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."password_issue"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
