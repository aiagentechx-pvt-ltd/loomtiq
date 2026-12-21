CREATE TABLE "iam"."floor_device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"location_label" text,
	"credential_hash" text NOT NULL,
	"enrolled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enrolled_by" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"last_seen_at" timestamp with time zone,
	"version" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "iam"."floor_device" ADD CONSTRAINT "floor_device_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "floor_device_organization_idx" ON "iam"."floor_device" USING btree ("organization_id","revoked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "floor_device_credential_hash_idx" ON "iam"."floor_device" USING btree ("credential_hash");