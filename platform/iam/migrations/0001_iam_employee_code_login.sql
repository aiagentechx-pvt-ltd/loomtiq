CREATE TABLE "iam"."login" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"login_id" text NOT NULL,
	"login_key" text NOT NULL,
	"must_change" boolean DEFAULT false NOT NULL,
	"temporary_expires_at" timestamp with time zone,
	"temporary_consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."organization_host" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"host" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "iam"."login" ADD CONSTRAINT "login_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "iam"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."login" ADD CONSTRAINT "login_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."organization_host" ADD CONSTRAINT "organization_host_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "login_organization_key_uidx" ON "iam"."login" USING btree ("organization_id","login_key");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_host_host_uidx" ON "iam"."organization_host" USING btree ("host");--> statement-breakpoint
CREATE INDEX "organization_host_organizationId_idx" ON "iam"."organization_host" USING btree ("organization_id");