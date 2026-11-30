CREATE TABLE "master_data"."item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"base_unit_id" uuid NOT NULL,
	"base_decimals" integer NOT NULL,
	"round_mode" text DEFAULT 'half-up' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "item_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "item_code_len_chk" CHECK (char_length("master_data"."item"."code") between 1 and 40),
	CONSTRAINT "item_name_len_chk" CHECK (char_length(btrim("master_data"."item"."name")) between 1 and 200),
	CONSTRAINT "item_base_decimals_chk" CHECK ("master_data"."item"."base_decimals" between 0 and 6),
	CONSTRAINT "item_round_mode_chk" CHECK ("master_data"."item"."round_mode" in ('half-up', 'half-even'))
);
--> statement-breakpoint
CREATE TABLE "master_data"."item_variant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"item_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"sku" text,
	"gtin" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "item_variant_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "item_variant_tenant_item_id_uk" UNIQUE("tenant_id","item_id","id"),
	CONSTRAINT "item_variant_code_len_chk" CHECK (char_length("master_data"."item_variant"."code") between 1 and 40),
	CONSTRAINT "item_variant_label_len_chk" CHECK (char_length(btrim("master_data"."item_variant"."label")) between 1 and 200),
	CONSTRAINT "item_variant_sku_len_chk" CHECK ("master_data"."item_variant"."sku" is null or char_length("master_data"."item_variant"."sku") between 1 and 40),
	CONSTRAINT "item_variant_gtin_chk" CHECK ("master_data"."item_variant"."gtin" is null or "master_data"."item_variant"."gtin" ~ '^([0-9]{8}|[0-9]{12,14})$')
);
--> statement-breakpoint
ALTER TABLE "master_data"."item_variant" ADD CONSTRAINT "item_variant_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "master_data"."item"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_tenant_code_lower_uidx" ON "master_data"."item" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "item_variant_tenant_item_code_lower_uidx" ON "master_data"."item_variant" USING btree ("tenant_id","item_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "item_variant_tenant_gtin_uidx" ON "master_data"."item_variant" USING btree ("tenant_id","gtin") WHERE "master_data"."item_variant"."gtin" is not null;--> statement-breakpoint
CREATE INDEX "item_variant_tenant_sku_idx" ON "master_data"."item_variant" USING btree ("tenant_id","sku");