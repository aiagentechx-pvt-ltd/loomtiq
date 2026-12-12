CREATE TABLE "purchasing"."goods_receipt_package_weight" (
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
	"gross_weight_value" numeric(20, 6) NOT NULL,
	"gross_weight_unit" text NOT NULL,
	"declared_gross_weight_value" numeric(20, 6),
	"declared_gross_weight_unit" text,
	"over_percent" numeric(20, 6),
	"under_percent" numeric(20, 6),
	"result" text NOT NULL,
	"reason_code" text,
	"weighed_at" timestamp with time zone NOT NULL,
	"weighed_by_id" uuid NOT NULL,
	"weighed_by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_package_weight_gross_chk" CHECK ("purchasing"."goods_receipt_package_weight"."gross_weight_value" > 0),
	CONSTRAINT "goods_receipt_package_weight_gross_unit_chk" CHECK ("purchasing"."goods_receipt_package_weight"."gross_weight_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "goods_receipt_package_weight_declared_pair_chk" CHECK (("purchasing"."goods_receipt_package_weight"."declared_gross_weight_value" is null) = ("purchasing"."goods_receipt_package_weight"."declared_gross_weight_unit" is null)),
	CONSTRAINT "goods_receipt_package_weight_declared_chk" CHECK ("purchasing"."goods_receipt_package_weight"."declared_gross_weight_value" is null or "purchasing"."goods_receipt_package_weight"."declared_gross_weight_value" > 0),
	CONSTRAINT "goods_receipt_package_weight_declared_unit_chk" CHECK ("purchasing"."goods_receipt_package_weight"."declared_gross_weight_unit" is null or "purchasing"."goods_receipt_package_weight"."declared_gross_weight_unit" = "purchasing"."goods_receipt_package_weight"."gross_weight_unit"),
	CONSTRAINT "goods_receipt_package_weight_percent_pair_chk" CHECK (("purchasing"."goods_receipt_package_weight"."over_percent" is null) = ("purchasing"."goods_receipt_package_weight"."under_percent" is null)),
	CONSTRAINT "goods_receipt_package_weight_percent_chk" CHECK (("purchasing"."goods_receipt_package_weight"."over_percent" is null or "purchasing"."goods_receipt_package_weight"."over_percent" >= 0) and ("purchasing"."goods_receipt_package_weight"."under_percent" is null or "purchasing"."goods_receipt_package_weight"."under_percent" >= 0)),
	CONSTRAINT "goods_receipt_package_weight_result_chk" CHECK ("purchasing"."goods_receipt_package_weight"."result" in ('within', 'over', 'under', 'not_checked')),
	CONSTRAINT "goods_receipt_package_weight_not_checked_chk" CHECK (("purchasing"."goods_receipt_package_weight"."result" = 'not_checked') = ("purchasing"."goods_receipt_package_weight"."over_percent" is null or "purchasing"."goods_receipt_package_weight"."declared_gross_weight_value" is null)),
	CONSTRAINT "goods_receipt_package_weight_reason_chk" CHECK ("purchasing"."goods_receipt_package_weight"."reason_code" is null or (char_length("purchasing"."goods_receipt_package_weight"."reason_code") between 1 and 40 and "purchasing"."goods_receipt_package_weight"."result" in ('over', 'under')))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_package_weight" ADD CONSTRAINT "goods_receipt_package_weight_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_package_weight" ADD CONSTRAINT "goods_receipt_package_weight_unit_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_unit_id") REFERENCES "purchasing"."expected_receipt_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_receipt_package_weight_package_idx" ON "purchasing"."goods_receipt_package_weight" USING btree ("tenant_id","goods_receipt_id","expected_receipt_unit_id");