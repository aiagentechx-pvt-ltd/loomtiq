CREATE TABLE "purchasing"."expected_receipt_unit" (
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
	"package_code" text NOT NULL,
	"label" text NOT NULL,
	"type_key" text NOT NULL,
	"lot_code" text,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"net_weight_value" numeric(20, 6),
	"net_weight_unit" text,
	"gross_weight_value" numeric(20, 6),
	"gross_weight_unit" text,
	CONSTRAINT "expected_receipt_unit_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "expected_receipt_unit_label_uk" UNIQUE("tenant_id","expected_receipt_id","label"),
	CONSTRAINT "expected_receipt_unit_quantity_chk" CHECK ("purchasing"."expected_receipt_unit"."quantity_value" > 0),
	CONSTRAINT "expected_receipt_unit_unit_chk" CHECK ("purchasing"."expected_receipt_unit"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "expected_receipt_unit_net_weight_pair_chk" CHECK (("purchasing"."expected_receipt_unit"."net_weight_value" is null) = ("purchasing"."expected_receipt_unit"."net_weight_unit" is null)),
	CONSTRAINT "expected_receipt_unit_net_weight_chk" CHECK ("purchasing"."expected_receipt_unit"."net_weight_value" > 0),
	CONSTRAINT "expected_receipt_unit_net_weight_unit_chk" CHECK ("purchasing"."expected_receipt_unit"."net_weight_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "expected_receipt_unit_gross_weight_pair_chk" CHECK (("purchasing"."expected_receipt_unit"."gross_weight_value" is null) = ("purchasing"."expected_receipt_unit"."gross_weight_unit" is null)),
	CONSTRAINT "expected_receipt_unit_gross_weight_chk" CHECK ("purchasing"."expected_receipt_unit"."gross_weight_value" > 0),
	CONSTRAINT "expected_receipt_unit_gross_weight_unit_chk" CHECK ("purchasing"."expected_receipt_unit"."gross_weight_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
CREATE TABLE "purchasing"."expected_receipt_unit_attribute" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"expected_receipt_unit_id" uuid NOT NULL,
	"attribute_code" text NOT NULL,
	"value_text" text,
	"value_decimal" numeric(20, 6),
	"value_unit" text,
	"value_date" date,
	"value_bool" boolean,
	"source" text NOT NULL,
	CONSTRAINT "expected_receipt_unit_attribute_uk" UNIQUE("tenant_id","expected_receipt_unit_id","attribute_code"),
	CONSTRAINT "expected_receipt_unit_attribute_one_value_chk" CHECK (num_nonnulls("purchasing"."expected_receipt_unit_attribute"."value_text", "purchasing"."expected_receipt_unit_attribute"."value_decimal", "purchasing"."expected_receipt_unit_attribute"."value_date", "purchasing"."expected_receipt_unit_attribute"."value_bool") = 1),
	CONSTRAINT "expected_receipt_unit_attribute_unit_chk" CHECK ("purchasing"."expected_receipt_unit_attribute"."value_unit" is null or ("purchasing"."expected_receipt_unit_attribute"."value_decimal" is not null and "purchasing"."expected_receipt_unit_attribute"."value_unit" ~ '^[A-Za-z0-9]{1,10}$')),
	CONSTRAINT "expected_receipt_unit_attribute_source_chk" CHECK ("purchasing"."expected_receipt_unit_attribute"."source" in ('supplier'))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_unit" ADD CONSTRAINT "expected_receipt_unit_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_unit" ADD CONSTRAINT "expected_receipt_unit_line_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_line_id") REFERENCES "purchasing"."expected_receipt_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_unit_attribute" ADD CONSTRAINT "expected_receipt_unit_attribute_unit_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_unit_id") REFERENCES "purchasing"."expected_receipt_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expected_receipt_unit_package_code_uidx" ON "purchasing"."expected_receipt_unit" USING btree ("tenant_id","package_code");