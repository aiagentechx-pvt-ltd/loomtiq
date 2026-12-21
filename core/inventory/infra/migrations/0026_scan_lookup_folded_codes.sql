ALTER TABLE "inventory"."location" ADD COLUMN "path_folded" text GENERATED ALWAYS AS (lower("inventory"."location"."path")) STORED;--> statement-breakpoint
ALTER TABLE "inventory"."lot" ADD COLUMN "code_folded" text GENERATED ALWAYS AS (lower("inventory"."lot"."code")) STORED;--> statement-breakpoint
ALTER TABLE "inventory"."handling_unit" ADD COLUMN "code_folded" text GENERATED ALWAYS AS (lower("inventory"."handling_unit"."code")) STORED;--> statement-breakpoint
CREATE INDEX "item_variant_copy_tenant_gtin_idx" ON "inventory"."item_variant_copy" USING btree ("tenant_id","gtin");--> statement-breakpoint
CREATE INDEX "location_tenant_path_folded_idx" ON "inventory"."location" USING btree ("tenant_id","path_folded");--> statement-breakpoint
CREATE INDEX "lot_tenant_code_folded_idx" ON "inventory"."lot" USING btree ("tenant_id","code_folded");--> statement-breakpoint
CREATE INDEX "handling_unit_tenant_code_folded_idx" ON "inventory"."handling_unit" USING btree ("tenant_id","code_folded");