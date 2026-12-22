DROP INDEX "org"."organisation_code_uidx";--> statement-breakpoint
DROP INDEX "org"."organisation_name_uidx";--> statement-breakpoint
CREATE UNIQUE INDEX "organisation_tenant_code_lower_uidx" ON "org"."organisation" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "organisation_tenant_name_lower_uidx" ON "org"."organisation" USING btree ("tenant_id",lower("name"));