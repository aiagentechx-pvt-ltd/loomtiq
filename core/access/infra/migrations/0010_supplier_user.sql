ALTER TABLE "access"."app_user" ADD COLUMN "user_kind" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "party_id" uuid;--> statement-breakpoint
CREATE INDEX "app_user_tenant_party_idx" ON "access"."app_user" USING btree ("tenant_id","party_id") WHERE "access"."app_user"."party_id" is not null;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD CONSTRAINT "app_user_kind_chk" CHECK ("access"."app_user"."user_kind" in ('staff', 'supplier'));--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD CONSTRAINT "app_user_party_chk" CHECK (("access"."app_user"."user_kind" = 'supplier') = ("access"."app_user"."party_id" is not null));