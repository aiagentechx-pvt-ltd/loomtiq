CREATE TABLE "access"."push_device" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"user_id" uuid NOT NULL,
	"device_install_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"token" text NOT NULL,
	"app_version" text NOT NULL,
	CONSTRAINT "push_device_platform_chk" CHECK ("access"."push_device"."platform" in ('android'))
);
--> statement-breakpoint
ALTER TABLE "access"."push_device" ADD CONSTRAINT "push_device_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "push_device_tenant_install_uidx" ON "access"."push_device" USING btree ("tenant_id","device_install_id");--> statement-breakpoint
CREATE INDEX "push_device_tenant_user_idx" ON "access"."push_device" USING btree ("tenant_id","user_id");
--> statement-breakpoint
alter table "access"."push_device" enable row level security;
--> statement-breakpoint
alter table "access"."push_device" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "access"."push_device"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
