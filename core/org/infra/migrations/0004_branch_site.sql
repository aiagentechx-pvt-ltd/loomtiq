ALTER TABLE "org"."branch" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "org"."branch" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "org"."branch" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "org"."branch" ADD CONSTRAINT "branch_coordinates_chk" CHECK ((("org"."branch"."latitude" is null and "org"."branch"."longitude" is null) or ("org"."branch"."latitude" is not null and "org"."branch"."longitude" is not null and "org"."branch"."latitude" >= -90 and "org"."branch"."latitude" <= 90 and "org"."branch"."longitude" >= -180 and "org"."branch"."longitude" <= 180)));--> statement-breakpoint
DROP INDEX "org"."branch_tenant_code_uidx";--> statement-breakpoint
CREATE UNIQUE INDEX "branch_tenant_code_lower_uidx" ON "org"."branch" USING btree ("tenant_id", lower("code"));
