ALTER TABLE "access"."app_user" ADD COLUMN "display_name" text;
--> statement-breakpoint
UPDATE "access"."app_user" SET "display_name" = "email" WHERE "display_name" IS NULL;
--> statement-breakpoint
ALTER TABLE "access"."app_user" ALTER COLUMN "display_name" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "active" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "access"."role" ADD COLUMN "active" boolean DEFAULT true NOT NULL;
