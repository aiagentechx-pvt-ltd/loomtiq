DROP INDEX "purchasing"."expected_receipt_live_supplier_document_uidx";--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt" ADD COLUMN "supplier_document_year" text;--> statement-breakpoint
-- Receipts already stored take the calendar year of their arrival date, so the check below holds.
-- Row-level security is forced on the owner and no tenant is set here, so without lifting FORCE
-- the update would see no rows and still succeed.
ALTER TABLE "purchasing"."expected_receipt" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "purchasing"."expected_receipt" SET "supplier_document_year" = to_char("expected_arrival_date", 'YYYY') WHERE "supplier_document_ref" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "expected_receipt_live_supplier_document_uidx" ON "purchasing"."expected_receipt" USING btree ("tenant_id","supplier_id","supplier_document_ref","supplier_document_year") WHERE "purchasing"."expected_receipt"."supplier_document_ref" is not null and "purchasing"."expected_receipt"."status" in ('draft', 'submitted');--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt" ADD CONSTRAINT "expected_receipt_supplier_document_year_chk" CHECK ("purchasing"."expected_receipt"."supplier_document_ref" is null or "purchasing"."expected_receipt"."supplier_document_year" is not null);