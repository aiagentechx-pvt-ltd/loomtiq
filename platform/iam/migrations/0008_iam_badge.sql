CREATE TABLE "iam"."badge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" text
);
--> statement-breakpoint
ALTER TABLE "iam"."badge" ADD CONSTRAINT "badge_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."badge" ADD CONSTRAINT "badge_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "iam"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "badge_token_hash_idx" ON "iam"."badge" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "badge_one_active_per_user_idx" ON "iam"."badge" USING btree ("user_id") WHERE "revoked_at" is null;--> statement-breakpoint
CREATE INDEX "badge_organization_user_idx" ON "iam"."badge" USING btree ("organization_id","user_id");