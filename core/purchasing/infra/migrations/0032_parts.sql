CREATE TABLE "purchasing"."expected_receipt_line_closure" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"expected_receipt_line_id" uuid NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"unit" text NOT NULL,
	"decision" text NOT NULL,
	"reason_code" text NOT NULL,
	"note" text,
	"needed_approval" boolean NOT NULL,
	"closed_on" date NOT NULL,
	CONSTRAINT "expected_receipt_line_closure_quantity_chk" CHECK ("purchasing"."expected_receipt_line_closure"."quantity_value" > 0),
	CONSTRAINT "expected_receipt_line_closure_unit_chk" CHECK ("purchasing"."expected_receipt_line_closure"."unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "expected_receipt_line_closure_decision_chk" CHECK ("purchasing"."expected_receipt_line_closure"."decision" in ('accept', 'claim')),
	CONSTRAINT "expected_receipt_line_closure_reason_chk" CHECK (char_length("purchasing"."expected_receipt_line_closure"."reason_code") between 1 and 40)
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_discrepancy" DROP CONSTRAINT "goods_receipt_discrepancy_disposition_chk";--> statement-breakpoint
DROP INDEX "purchasing"."expected_receipt_live_supplier_document_uidx";--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line_closure" ADD CONSTRAINT "expected_receipt_line_closure_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line_closure" ADD CONSTRAINT "expected_receipt_line_closure_line_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_line_id") REFERENCES "purchasing"."expected_receipt_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expected_receipt_line_closure_receipt_idx" ON "purchasing"."expected_receipt_line_closure" USING btree ("tenant_id","expected_receipt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "expected_receipt_live_supplier_document_uidx" ON "purchasing"."expected_receipt" USING btree ("tenant_id","supplier_id","supplier_document_ref","supplier_document_year") WHERE "purchasing"."expected_receipt"."supplier_document_ref" is not null and "purchasing"."expected_receipt"."status" in ('draft', 'submitted', 'received');--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_discrepancy" ADD CONSTRAINT "goods_receipt_discrepancy_disposition_chk" CHECK ("purchasing"."goods_receipt_discrepancy"."disposition" in ('accept', 'return', 'claim', 'inspect', 'keep_open'));