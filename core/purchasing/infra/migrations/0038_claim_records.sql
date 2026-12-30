CREATE TABLE "purchasing"."goods_receipt_claim_replacement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_line_id" uuid NOT NULL,
	"supplier_claim_id" uuid NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	CONSTRAINT "goods_receipt_claim_replacement_uk" UNIQUE("tenant_id","goods_receipt_line_id","supplier_claim_id"),
	CONSTRAINT "goods_receipt_claim_replacement_quantity_chk" CHECK ("purchasing"."goods_receipt_claim_replacement"."quantity_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchasing"."supplier_claim" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"goods_receipt_id" uuid,
	"goods_receipt_discrepancy_id" uuid,
	"expected_receipt_line_closure_id" uuid,
	"kind" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"open_value" numeric(20, 6) NOT NULL,
	"unit" text NOT NULL,
	"reason_code" text NOT NULL,
	"note" text,
	"status" text NOT NULL,
	"claimed_on" date NOT NULL,
	CONSTRAINT "supplier_claim_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "supplier_claim_discrepancy_uk" UNIQUE("tenant_id","goods_receipt_discrepancy_id"),
	CONSTRAINT "supplier_claim_closure_uk" UNIQUE("tenant_id","expected_receipt_line_closure_id"),
	CONSTRAINT "supplier_claim_source_chk" CHECK (num_nonnulls("purchasing"."supplier_claim"."goods_receipt_discrepancy_id", "purchasing"."supplier_claim"."expected_receipt_line_closure_id") = 1 and num_nonnulls("purchasing"."supplier_claim"."goods_receipt_id", "purchasing"."supplier_claim"."goods_receipt_discrepancy_id") <> 1),
	CONSTRAINT "supplier_claim_kind_chk" CHECK ("purchasing"."supplier_claim"."kind" in ('short', 'excess', 'damaged', 'wrong_item')),
	CONSTRAINT "supplier_claim_quantity_chk" CHECK ("purchasing"."supplier_claim"."quantity_value" > 0),
	CONSTRAINT "supplier_claim_unit_chk" CHECK ("purchasing"."supplier_claim"."unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "supplier_claim_reason_chk" CHECK (char_length("purchasing"."supplier_claim"."reason_code") between 1 and 40),
	CONSTRAINT "supplier_claim_status_chk" CHECK ("purchasing"."supplier_claim"."status" in ('open', 'partly_settled', 'settled', 'withdrawn')),
	CONSTRAINT "supplier_claim_open_chk" CHECK (case "purchasing"."supplier_claim"."status" when 'open' then "purchasing"."supplier_claim"."open_value" = "purchasing"."supplier_claim"."quantity_value" when 'partly_settled' then "purchasing"."supplier_claim"."open_value" > 0 and "purchasing"."supplier_claim"."open_value" < "purchasing"."supplier_claim"."quantity_value" else "purchasing"."supplier_claim"."open_value" = 0 end)
);
--> statement-breakpoint
CREATE TABLE "purchasing"."supplier_claim_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_claim_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"goods_receipt_id" uuid,
	"reason" text,
	"entered_by_name" text NOT NULL,
	CONSTRAINT "supplier_claim_entry_kind_chk" CHECK ("purchasing"."supplier_claim_entry"."kind" in ('settled_with_goods', 'settled_without_goods', 'withdrawn')),
	CONSTRAINT "supplier_claim_entry_quantity_chk" CHECK ("purchasing"."supplier_claim_entry"."quantity_value" > 0),
	CONSTRAINT "supplier_claim_entry_grounds_chk" CHECK (case when "purchasing"."supplier_claim_entry"."kind" = 'settled_with_goods' then "purchasing"."supplier_claim_entry"."goods_receipt_id" is not null and "purchasing"."supplier_claim_entry"."reason" is null else "purchasing"."supplier_claim_entry"."goods_receipt_id" is null and char_length(coalesce("purchasing"."supplier_claim_entry"."reason", '')) between 1 and 200 end)
);
--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line_closure" ADD CONSTRAINT "expected_receipt_line_closure_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id");
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_claim_replacement" ADD CONSTRAINT "goods_receipt_claim_replacement_line_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_line_id") REFERENCES "purchasing"."goods_receipt_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_claim_replacement" ADD CONSTRAINT "goods_receipt_claim_replacement_claim_fk" FOREIGN KEY ("tenant_id","branch_id","supplier_claim_id") REFERENCES "purchasing"."supplier_claim"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim" ADD CONSTRAINT "supplier_claim_order_line_fk" FOREIGN KEY ("tenant_id","branch_id","purchase_order_line_id") REFERENCES "purchasing"."purchase_order_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim" ADD CONSTRAINT "supplier_claim_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim" ADD CONSTRAINT "supplier_claim_discrepancy_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_discrepancy_id") REFERENCES "purchasing"."goods_receipt_discrepancy"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim" ADD CONSTRAINT "supplier_claim_closure_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_line_closure_id") REFERENCES "purchasing"."expected_receipt_line_closure"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim_entry" ADD CONSTRAINT "supplier_claim_entry_claim_fk" FOREIGN KEY ("tenant_id","branch_id","supplier_claim_id") REFERENCES "purchasing"."supplier_claim"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "purchasing"."supplier_claim_entry" ADD CONSTRAINT "supplier_claim_entry_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "supplier_claim_order_line_idx" ON "purchasing"."supplier_claim" USING btree ("tenant_id","purchase_order_line_id");
--> statement-breakpoint
CREATE INDEX "supplier_claim_supplier_idx" ON "purchasing"."supplier_claim" USING btree ("tenant_id","supplier_id");
--> statement-breakpoint
CREATE INDEX "supplier_claim_entry_claim_idx" ON "purchasing"."supplier_claim_entry" USING btree ("tenant_id","supplier_claim_id");
--> statement-breakpoint
CREATE INDEX "supplier_claim_entry_receipt_idx" ON "purchasing"."supplier_claim_entry" USING btree ("tenant_id","goods_receipt_id");
