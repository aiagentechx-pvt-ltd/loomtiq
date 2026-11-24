CREATE TABLE "access"."branch_access_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"user_id" uuid NOT NULL,
	"branch_text" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'waiting' NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"answered_at" timestamp with time zone,
	"desk_note" text,
	"branch_id" uuid,
	CONSTRAINT "branch_access_request_status" CHECK ("access"."branch_access_request"."status" in ('waiting', 'declined', 'approved')),
	CONSTRAINT "branch_access_request_answer" CHECK (("access"."branch_access_request"."status" = 'waiting') = ("access"."branch_access_request"."answered_at" is null)
        and ("access"."branch_access_request"."status" = 'approved') = ("access"."branch_access_request"."branch_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "last_branch_id" uuid;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "last_branch_code" text;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "last_branch_name" text;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "last_branch_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "access"."branch_access_request" ADD CONSTRAINT "branch_access_request_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_access_request_tenant_user_idx" ON "access"."branch_access_request" USING btree ("tenant_id","user_id","sent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_access_request_waiting_uidx" ON "access"."branch_access_request" USING btree ("tenant_id","user_id") WHERE "access"."branch_access_request"."status" = 'waiting';
--> statement-breakpoint
alter table "access"."branch_access_request" enable row level security;
--> statement-breakpoint
alter table "access"."branch_access_request" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."branch_access_request"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
