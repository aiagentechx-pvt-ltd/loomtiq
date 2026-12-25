CREATE TABLE "master_data"."attribute_value" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"attribute_code" text NOT NULL,
	"subject_version" integer NOT NULL,
	"value_type" text NOT NULL,
	"cleared" boolean DEFAULT false NOT NULL,
	"value_text" text,
	"value_decimal" numeric(20, 6),
	"value_unit" text,
	"value_date" date,
	"value_bool" boolean,
	"reason" text,
	CONSTRAINT "attribute_value_code_chk" CHECK ("master_data"."attribute_value"."attribute_code" ~ '^[a-z0-9][a-z0-9_]{0,39}$'),
	CONSTRAINT "attribute_value_type_chk" CHECK ("master_data"."attribute_value"."value_type" in ('text', 'decimal', 'date', 'boolean', 'enumerated')),
	CONSTRAINT "attribute_value_columns_chk" CHECK (case
    when "master_data"."attribute_value"."cleared" then num_nonnulls("master_data"."attribute_value"."value_text", "master_data"."attribute_value"."value_decimal", "master_data"."attribute_value"."value_unit", "master_data"."attribute_value"."value_date", "master_data"."attribute_value"."value_bool") = 0
    when "master_data"."attribute_value"."value_type" = 'decimal' then num_nonnulls("master_data"."attribute_value"."value_text", "master_data"."attribute_value"."value_decimal", "master_data"."attribute_value"."value_unit", "master_data"."attribute_value"."value_date", "master_data"."attribute_value"."value_bool") = 2 and "master_data"."attribute_value"."value_decimal" is not null and "master_data"."attribute_value"."value_unit" is not null
    when "master_data"."attribute_value"."value_type" = 'date' then num_nonnulls("master_data"."attribute_value"."value_text", "master_data"."attribute_value"."value_decimal", "master_data"."attribute_value"."value_unit", "master_data"."attribute_value"."value_date", "master_data"."attribute_value"."value_bool") = 1 and "master_data"."attribute_value"."value_date" is not null
    when "master_data"."attribute_value"."value_type" = 'boolean' then num_nonnulls("master_data"."attribute_value"."value_text", "master_data"."attribute_value"."value_decimal", "master_data"."attribute_value"."value_unit", "master_data"."attribute_value"."value_date", "master_data"."attribute_value"."value_bool") = 1 and "master_data"."attribute_value"."value_bool" is not null
    else num_nonnulls("master_data"."attribute_value"."value_text", "master_data"."attribute_value"."value_decimal", "master_data"."attribute_value"."value_unit", "master_data"."attribute_value"."value_date", "master_data"."attribute_value"."value_bool") = 1 and "master_data"."attribute_value"."value_text" is not null
  end),
	CONSTRAINT "attribute_value_text_len_chk" CHECK ("master_data"."attribute_value"."value_text" is null or ("master_data"."attribute_value"."value_text" ~ '[^[:space:]]' and char_length("master_data"."attribute_value"."value_text") <= 1000)),
	CONSTRAINT "attribute_value_unit_chk" CHECK ("master_data"."attribute_value"."value_unit" is null or "master_data"."attribute_value"."value_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "attribute_value_version_chk" CHECK ("master_data"."attribute_value"."subject_version" >= 1),
	CONSTRAINT "attribute_value_reason_len_chk" CHECK ("master_data"."attribute_value"."reason" is null or char_length("master_data"."attribute_value"."reason") <= 200)
);
--> statement-breakpoint
ALTER TABLE "master_data"."item" ADD COLUMN "item_class" text;--> statement-breakpoint
ALTER TABLE "master_data"."attribute_value" ADD CONSTRAINT "attribute_value_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "master_data"."item"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_data"."attribute_value" ADD CONSTRAINT "attribute_value_variant_fk" FOREIGN KEY ("tenant_id","item_id","variant_id") REFERENCES "master_data"."item_variant"("tenant_id","item_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attribute_value_item_version_uidx" ON "master_data"."attribute_value" USING btree ("tenant_id","item_id","attribute_code","subject_version") WHERE "master_data"."attribute_value"."variant_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "attribute_value_variant_version_uidx" ON "master_data"."attribute_value" USING btree ("tenant_id","variant_id","attribute_code","subject_version") WHERE "master_data"."attribute_value"."variant_id" is not null;--> statement-breakpoint
CREATE INDEX "attribute_value_tenant_item_idx" ON "master_data"."attribute_value" USING btree ("tenant_id","item_id");--> statement-breakpoint
ALTER TABLE "master_data"."item" ADD CONSTRAINT "item_item_class_chk" CHECK ("master_data"."item"."item_class" is null or "master_data"."item"."item_class" ~ '^[a-z0-9][a-z0-9_]{0,39}$');