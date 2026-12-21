CREATE INDEX "item_variant_copy_tenant_gtin_idx" ON "inventory"."item_variant_copy" USING btree ("tenant_id","gtin");--> statement-breakpoint
CREATE INDEX "lot_tenant_code_lower_idx" ON "inventory"."lot" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE INDEX "handling_unit_tenant_code_lower_idx" ON "inventory"."handling_unit" USING btree ("tenant_id",lower("code"));