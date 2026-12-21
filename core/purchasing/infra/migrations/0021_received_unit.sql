CREATE TABLE "purchasing"."goods_receipt_pallet" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"code" text NOT NULL,
	"type_key" text NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"opened_by_id" uuid NOT NULL,
	"opened_by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_pallet_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "goods_receipt_pallet_code_uk" UNIQUE("tenant_id","goods_receipt_id","code"),
	CONSTRAINT "goods_receipt_pallet_receipt_id_uk" UNIQUE("tenant_id","branch_id","goods_receipt_id","id")
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt_pallet_closure" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_pallet_id" uuid NOT NULL,
	"closed_at" timestamp with time zone NOT NULL,
	"closed_by_id" uuid NOT NULL,
	"closed_by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_pallet_closure_pallet_uk" UNIQUE("tenant_id","goods_receipt_pallet_id")
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt_received_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"expected_receipt_unit_id" uuid NOT NULL,
	"goods_receipt_pallet_id" uuid NOT NULL,
	"code" text NOT NULL,
	"type_key" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"received_by_id" uuid NOT NULL,
	"received_by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_received_unit_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "goods_receipt_received_unit_package_uk" UNIQUE("tenant_id","goods_receipt_id","expected_receipt_unit_id"),
	CONSTRAINT "goods_receipt_received_unit_quantity_chk" CHECK ("purchasing"."goods_receipt_received_unit"."quantity_value" > 0),
	CONSTRAINT "goods_receipt_received_unit_unit_chk" CHECK ("purchasing"."goods_receipt_received_unit"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
CREATE TABLE "purchasing"."goods_receipt_received_unit_attribute" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_received_unit_id" uuid NOT NULL,
	"attribute_code" text NOT NULL,
	"source" text NOT NULL,
	"value_text" text,
	"value_decimal" numeric(20, 6),
	"value_unit" text,
	"value_date" date,
	"value_bool" boolean,
	CONSTRAINT "goods_receipt_received_unit_attribute_uk" UNIQUE("tenant_id","goods_receipt_received_unit_id","attribute_code"),
	CONSTRAINT "goods_receipt_received_unit_attribute_one_value_chk" CHECK (num_nonnulls("purchasing"."goods_receipt_received_unit_attribute"."value_text", "purchasing"."goods_receipt_received_unit_attribute"."value_decimal", "purchasing"."goods_receipt_received_unit_attribute"."value_date", "purchasing"."goods_receipt_received_unit_attribute"."value_bool") = 1),
	CONSTRAINT "goods_receipt_received_unit_attribute_unit_chk" CHECK ("purchasing"."goods_receipt_received_unit_attribute"."value_unit" is null or ("purchasing"."goods_receipt_received_unit_attribute"."value_decimal" is not null and "purchasing"."goods_receipt_received_unit_attribute"."value_unit" ~ '^[A-Za-z0-9]{1,10}$')),
	CONSTRAINT "goods_receipt_received_unit_attribute_source_chk" CHECK ("purchasing"."goods_receipt_received_unit_attribute"."source" in ('measured'))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_pallet" ADD CONSTRAINT "goods_receipt_pallet_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_pallet_closure" ADD CONSTRAINT "goods_receipt_pallet_closure_pallet_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_pallet_id") REFERENCES "purchasing"."goods_receipt_pallet"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_received_unit" ADD CONSTRAINT "goods_receipt_received_unit_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_received_unit" ADD CONSTRAINT "goods_receipt_received_unit_package_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_unit_id") REFERENCES "purchasing"."expected_receipt_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_received_unit" ADD CONSTRAINT "goods_receipt_received_unit_pallet_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id","goods_receipt_pallet_id") REFERENCES "purchasing"."goods_receipt_pallet"("tenant_id","branch_id","goods_receipt_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_received_unit_attribute" ADD CONSTRAINT "goods_receipt_received_unit_attribute_unit_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_received_unit_id") REFERENCES "purchasing"."goods_receipt_received_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_receipt_received_unit_pallet_idx" ON "purchasing"."goods_receipt_received_unit" USING btree ("tenant_id","goods_receipt_pallet_id");