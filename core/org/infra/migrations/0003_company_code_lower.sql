DROP INDEX "org"."company_tenant_code_uidx";
--> statement-breakpoint
CREATE UNIQUE INDEX "company_tenant_code_lower_uidx" ON "org"."company" USING btree ("tenant_id", lower("code"));
