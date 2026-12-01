CREATE TABLE "purchasing"."expected_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" text,
	"status" text NOT NULL,
	"submitted_by" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"expected_arrival_date" date NOT NULL,
	"supplier_document_ref" text,
	"vehicle_ref" text,
	"replaces" uuid,
	CONSTRAINT "expected_receipt_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "expected_receipt_status_chk" CHECK ("purchasing"."expected_receipt"."status" in ('draft', 'submitted', 'voided', 'received')),
	CONSTRAINT "expected_receipt_submitted_by_chk" CHECK ("purchasing"."expected_receipt"."submitted_by" in ('buyer', 'supplier'))
);
--> statement-breakpoint
CREATE TABLE "purchasing"."expected_receipt_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"supplier_lot_code" text,
	CONSTRAINT "expected_receipt_line_po_line_uk" UNIQUE("tenant_id","expected_receipt_id","purchase_order_line_id"),
	CONSTRAINT "expected_receipt_line_quantity_chk" CHECK ("purchasing"."expected_receipt_line"."quantity_value" > 0),
	CONSTRAINT "expected_receipt_line_unit_chk" CHECK ("purchasing"."expected_receipt_line"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" text,
	"status" text NOT NULL,
	"business_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"expected_receipt_id" uuid,
	"delivery_note_ref" text,
	"vehicle_ref" text,
	"started_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_by_name" text NOT NULL,
	"last_saved_by_name" text NOT NULL,
	"last_saved_by" uuid NOT NULL,
	"movement_id" uuid,
	CONSTRAINT "goods_receipt_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "goods_receipt_status_chk" CHECK ("purchasing"."goods_receipt"."status" in ('draft', 'confirmed', 'discarded'))
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt_discrepancy" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_line_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"reason_code" text NOT NULL,
	"disposition" text NOT NULL,
	"note" text,
	CONSTRAINT "goods_receipt_discrepancy_kind_chk" CHECK ("purchasing"."goods_receipt_discrepancy"."kind" in ('short', 'excess', 'damaged', 'wrong_item')),
	CONSTRAINT "goods_receipt_discrepancy_quantity_chk" CHECK ("purchasing"."goods_receipt_discrepancy"."quantity_value" > 0),
	CONSTRAINT "goods_receipt_discrepancy_reason_chk" CHECK (char_length("purchasing"."goods_receipt_discrepancy"."reason_code") between 1 and 40),
	CONSTRAINT "goods_receipt_discrepancy_disposition_chk" CHECK ("purchasing"."goods_receipt_discrepancy"."disposition" in ('accept', 'return', 'claim', 'inspect'))
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"expected_value" numeric(20, 6) NOT NULL,
	"open_value" numeric(20, 6) NOT NULL,
	"counted_value" numeric(20, 6) NOT NULL,
	"accepted_value" numeric(20, 6) NOT NULL,
	"unit" text NOT NULL,
	"to_location_id" uuid NOT NULL,
	"lot_code" text,
	CONSTRAINT "goods_receipt_line_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "goods_receipt_line_number_uk" UNIQUE("tenant_id","goods_receipt_id","line_number"),
	CONSTRAINT "goods_receipt_line_number_chk" CHECK ("purchasing"."goods_receipt_line"."line_number" >= 1),
	CONSTRAINT "goods_receipt_line_quantities_chk" CHECK ("purchasing"."goods_receipt_line"."expected_value" >= 0 and "purchasing"."goods_receipt_line"."open_value" >= 0 and "purchasing"."goods_receipt_line"."counted_value" >= 0 and "purchasing"."goods_receipt_line"."accepted_value" >= 0),
	CONSTRAINT "goods_receipt_line_unit_chk" CHECK ("purchasing"."goods_receipt_line"."unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
CREATE TABLE "purchasing"."purchase_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"supplier_id" uuid NOT NULL,
	"order_date" date NOT NULL,
	"status" text NOT NULL,
	"currency" text,
	"note" text,
	"source_system_key" text DEFAULT 'loomtiq' NOT NULL,
	"source_external_id" text,
	CONSTRAINT "purchase_order_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "purchase_order_status_chk" CHECK ("purchasing"."purchase_order"."status" in ('draft', 'confirmed', 'cancelled', 'closed')),
	CONSTRAINT "purchase_order_revision_chk" CHECK ("purchasing"."purchase_order"."revision" >= 1)
);
--> statement-breakpoint
CREATE TABLE "purchasing"."purchase_order_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"ordered_value" numeric(20, 6) NOT NULL,
	"ordered_unit" text NOT NULL,
	"expected_date" date,
	"unit_price_amount" numeric(20, 6),
	"unit_price_currency" text,
	"note" text,
	"status" text NOT NULL,
	CONSTRAINT "purchase_order_line_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "purchase_order_line_number_uk" UNIQUE("tenant_id","purchase_order_id","line_number"),
	CONSTRAINT "purchase_order_line_number_chk" CHECK ("purchasing"."purchase_order_line"."line_number" >= 1),
	CONSTRAINT "purchase_order_line_ordered_chk" CHECK ("purchasing"."purchase_order_line"."ordered_value" > 0),
	CONSTRAINT "purchase_order_line_unit_chk" CHECK ("purchasing"."purchase_order_line"."ordered_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "purchase_order_line_status_chk" CHECK ("purchasing"."purchase_order_line"."status" in ('open', 'closed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line" ADD CONSTRAINT "expected_receipt_line_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line" ADD CONSTRAINT "expected_receipt_line_po_line_fk" FOREIGN KEY ("tenant_id","branch_id","purchase_order_line_id") REFERENCES "purchasing"."purchase_order_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt" ADD CONSTRAINT "goods_receipt_expected_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_discrepancy" ADD CONSTRAINT "goods_receipt_discrepancy_line_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_line_id") REFERENCES "purchasing"."goods_receipt_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_po_line_fk" FOREIGN KEY ("tenant_id","branch_id","purchase_order_line_id") REFERENCES "purchasing"."purchase_order_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."purchase_order_line" ADD CONSTRAINT "purchase_order_line_order_fk" FOREIGN KEY ("tenant_id","branch_id","purchase_order_id") REFERENCES "purchasing"."purchase_order"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goods_receipt_tenant_number_uidx" ON "purchasing"."goods_receipt" USING btree ("tenant_id","number") WHERE "purchasing"."goods_receipt"."number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_tenant_number_uidx" ON "purchasing"."purchase_order" USING btree ("tenant_id","number") WHERE "purchasing"."purchase_order"."number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_tenant_source_uidx" ON "purchasing"."purchase_order" USING btree ("tenant_id","source_system_key","source_external_id") WHERE "purchasing"."purchase_order"."source_external_id" is not null;