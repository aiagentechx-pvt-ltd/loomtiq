CREATE TABLE "inventory"."lot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"item_id" uuid NOT NULL,
	"code" text NOT NULL,
	"origin_party_id" uuid,
	"origin_lot_code" text,
	"manufacture_date" date,
	"expiry_date" date,
	"retest_date" date,
	CONSTRAINT "lot_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "lot_tenant_item_id_uk" UNIQUE("tenant_id","item_id","id"),
	CONSTRAINT "lot_tenant_item_code_uk" UNIQUE("tenant_id","item_id","code"),
	CONSTRAINT "lot_code_chk" CHECK (char_length("inventory"."lot"."code") between 1 and 100),
	CONSTRAINT "lot_origin_lot_code_chk" CHECK ("inventory"."lot"."origin_lot_code" is null or char_length("inventory"."lot"."origin_lot_code") between 1 and 100),
	CONSTRAINT "lot_manufacture_expiry_chk" CHECK ("inventory"."lot"."manufacture_date" is null or "inventory"."lot"."expiry_date" is null or "inventory"."lot"."manufacture_date" <= "inventory"."lot"."expiry_date")
);
--> statement-breakpoint
CREATE TABLE "inventory"."attribute_value" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"lot_id" uuid,
	"handling_unit_id" uuid,
	"attribute_code" text NOT NULL,
	"value_type" text NOT NULL,
	"value_text" text,
	"value_decimal" numeric(20, 6),
	"value_unit" text,
	"value_date" date,
	"value_bool" boolean,
	"source" text NOT NULL,
	"reason_code" text,
	CONSTRAINT "attribute_value_code_chk" CHECK ("inventory"."attribute_value"."attribute_code" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "attribute_value_type_chk" CHECK ("inventory"."attribute_value"."value_type" in ('text', 'decimal', 'date', 'boolean', 'enumerated')),
	CONSTRAINT "attribute_value_source_chk" CHECK ("inventory"."attribute_value"."source" in ('supplier', 'measured')),
	CONSTRAINT "attribute_value_subject_chk" CHECK (num_nonnulls("inventory"."attribute_value"."lot_id", "inventory"."attribute_value"."handling_unit_id") = 1),
	CONSTRAINT "attribute_value_columns_chk" CHECK ((
    "inventory"."attribute_value"."value_type" in ('text', 'enumerated')
    and "inventory"."attribute_value"."value_text" is not null
    and "inventory"."attribute_value"."value_decimal" is null
    and "inventory"."attribute_value"."value_unit" is null
    and "inventory"."attribute_value"."value_date" is null
    and "inventory"."attribute_value"."value_bool" is null
  ) or (
    "inventory"."attribute_value"."value_type" = 'decimal'
    and "inventory"."attribute_value"."value_text" is null
    and "inventory"."attribute_value"."value_decimal" is not null
    and "inventory"."attribute_value"."value_unit" is not null
    and "inventory"."attribute_value"."value_date" is null
    and "inventory"."attribute_value"."value_bool" is null
  ) or (
    "inventory"."attribute_value"."value_type" = 'date'
    and "inventory"."attribute_value"."value_text" is null
    and "inventory"."attribute_value"."value_decimal" is null
    and "inventory"."attribute_value"."value_unit" is null
    and "inventory"."attribute_value"."value_date" is not null
    and "inventory"."attribute_value"."value_bool" is null
  ) or (
    "inventory"."attribute_value"."value_type" = 'boolean'
    and "inventory"."attribute_value"."value_text" is null
    and "inventory"."attribute_value"."value_decimal" is null
    and "inventory"."attribute_value"."value_unit" is null
    and "inventory"."attribute_value"."value_date" is null
    and "inventory"."attribute_value"."value_bool" is not null
  )),
	CONSTRAINT "attribute_value_unit_chk" CHECK ("inventory"."attribute_value"."value_unit" is null or "inventory"."attribute_value"."value_type" = 'decimal')
);
--> statement-breakpoint
ALTER TABLE "inventory"."lot" ADD CONSTRAINT "lot_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."attribute_value" ADD CONSTRAINT "attribute_value_lot_fk" FOREIGN KEY ("tenant_id","lot_id") REFERENCES "inventory"."lot"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attribute_value_tenant_lot_idx" ON "inventory"."attribute_value" USING btree ("tenant_id","lot_id");--> statement-breakpoint
CREATE INDEX "attribute_value_tenant_handling_unit_idx" ON "inventory"."attribute_value" USING btree ("tenant_id","handling_unit_id");--> statement-breakpoint
CREATE INDEX "attribute_value_tenant_code_decimal_idx" ON "inventory"."attribute_value" USING btree ("tenant_id","attribute_code","value_decimal");--> statement-breakpoint
CREATE INDEX "attribute_value_tenant_code_text_idx" ON "inventory"."attribute_value" USING btree ("tenant_id","attribute_code","value_text");--> statement-breakpoint
ALTER TABLE "inventory"."stock_key" ADD CONSTRAINT "stock_key_lot_fk" FOREIGN KEY ("tenant_id","item_id","lot_id") REFERENCES "inventory"."lot"("tenant_id","item_id","id") ON DELETE restrict ON UPDATE no action;