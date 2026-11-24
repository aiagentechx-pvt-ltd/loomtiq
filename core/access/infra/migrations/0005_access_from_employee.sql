ALTER TABLE "access"."app_user" ADD COLUMN "default_branch_id" uuid;--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD COLUMN "last_sign_in_at" timestamp with time zone;--> statement-breakpoint
-- A user who has signed in before takes the time of their latest browser session as their last sign-in.
-- The runner is the schema owner with no tenant set, so the forced policies would hide every row from
-- this backfill. The force is lifted on both tables for this transaction only (ALTER TABLE holds its
-- lock until commit) and restored below. The join keeps tenants apart.
ALTER TABLE "access"."app_user" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "access"."browser_session" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "access"."app_user" SET "last_sign_in_at" = "latest"."at" FROM (SELECT "tenant_id", "user_id", max("created_at") AS "at" FROM "access"."browser_session" GROUP BY "tenant_id", "user_id") AS "latest" WHERE "latest"."tenant_id" = "app_user"."tenant_id" AND "latest"."user_id" = "app_user"."id";--> statement-breakpoint
ALTER TABLE "access"."browser_session" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "access"."app_user" FORCE ROW LEVEL SECURITY;
