CREATE TABLE "production"."recipe" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"output_item_id" uuid NOT NULL,
	"output_variant_id" uuid,
	CONSTRAINT "recipe_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "recipe_output_uk" UNIQUE NULLS NOT DISTINCT("tenant_id","output_item_id","output_variant_id")
);
--> statement-breakpoint
CREATE TABLE "production"."recipe_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"recipe_version_id" uuid NOT NULL,
	"basis" text NOT NULL,
	"line_number" integer NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"stage" text,
	"quantity_value" numeric(20, 6),
	"quantity_unit" text,
	"percentage" numeric(20, 6),
	"is_balance" boolean DEFAULT false NOT NULL,
	"under_percent" numeric(20, 6) NOT NULL,
	"over_percent" numeric(20, 6) NOT NULL,
	"link_attribute_key" text,
	"link_rule" text,
	CONSTRAINT "recipe_line_number_uk" UNIQUE("tenant_id","recipe_version_id","line_number"),
	CONSTRAINT "recipe_line_number_chk" CHECK ("production"."recipe_line"."line_number" >= 1),
	CONSTRAINT "recipe_line_basis_chk" CHECK (("production"."recipe_line"."basis" = 'by_quantity' and "production"."recipe_line"."quantity_value" is not null and "production"."recipe_line"."quantity_unit" is not null and "production"."recipe_line"."percentage" is null and not "production"."recipe_line"."is_balance") or ("production"."recipe_line"."basis" = 'by_percentage' and "production"."recipe_line"."percentage" is not null and "production"."recipe_line"."quantity_value" is null and "production"."recipe_line"."quantity_unit" is null)),
	CONSTRAINT "recipe_line_quantity_chk" CHECK ("production"."recipe_line"."quantity_value" > 0),
	CONSTRAINT "recipe_line_quantity_unit_chk" CHECK ("production"."recipe_line"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "recipe_line_percentage_chk" CHECK ("production"."recipe_line"."percentage" > 0 and "production"."recipe_line"."percentage" <= 100),
	CONSTRAINT "recipe_line_tolerance_chk" CHECK ("production"."recipe_line"."under_percent" between 0 and 100 and "production"."recipe_line"."over_percent" >= 0),
	CONSTRAINT "recipe_line_stage_chk" CHECK (char_length("production"."recipe_line"."stage") between 1 and 80),
	CONSTRAINT "recipe_line_link_chk" CHECK (("production"."recipe_line"."link_attribute_key" is null) = ("production"."recipe_line"."link_rule" is null)),
	CONSTRAINT "recipe_line_link_attribute_key_chk" CHECK ("production"."recipe_line"."link_attribute_key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "recipe_line_link_rule_chk" CHECK ("production"."recipe_line"."link_rule" in ('multiply', 'divide'))
);
--> statement-breakpoint
CREATE TABLE "production"."recipe_output" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"recipe_version_id" uuid NOT NULL,
	"basis" text NOT NULL,
	"output_number" integer NOT NULL,
	"role" text NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"expected_percent" numeric(20, 6),
	"expected_value" numeric(20, 6),
	"expected_unit" text,
	CONSTRAINT "recipe_output_number_uk" UNIQUE("tenant_id","recipe_version_id","output_number"),
	CONSTRAINT "recipe_output_item_uk" UNIQUE NULLS NOT DISTINCT("tenant_id","recipe_version_id","item_id","variant_id"),
	CONSTRAINT "recipe_output_number_chk" CHECK ("production"."recipe_output"."output_number" >= 1),
	CONSTRAINT "recipe_output_role_chk" CHECK ("production"."recipe_output"."role" in ('main', 'co_product', 'by_product')),
	CONSTRAINT "recipe_output_expected_chk" CHECK (("production"."recipe_output"."expected_percent" is not null and "production"."recipe_output"."expected_value" is null and "production"."recipe_output"."expected_unit" is null) or ("production"."recipe_output"."basis" = 'by_quantity' and "production"."recipe_output"."expected_percent" is null and "production"."recipe_output"."expected_value" is not null and "production"."recipe_output"."expected_unit" is not null)),
	CONSTRAINT "recipe_output_expected_percent_chk" CHECK ("production"."recipe_output"."expected_percent" > 0),
	CONSTRAINT "recipe_output_expected_value_chk" CHECK ("production"."recipe_output"."expected_value" > 0),
	CONSTRAINT "recipe_output_expected_unit_chk" CHECK ("production"."recipe_output"."expected_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
CREATE TABLE "production"."recipe_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"recipe_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"basis" text NOT NULL,
	"status" text NOT NULL,
	"batch_quantity" numeric(20, 6),
	"batch_unit" text NOT NULL,
	"created_by_name" text NOT NULL,
	CONSTRAINT "recipe_version_number_uk" UNIQUE("tenant_id","recipe_id","version_number"),
	CONSTRAINT "recipe_version_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "recipe_version_tenant_id_basis_uk" UNIQUE("tenant_id","id","basis"),
	CONSTRAINT "recipe_version_number_chk" CHECK ("production"."recipe_version"."version_number" >= 1),
	CONSTRAINT "recipe_version_basis_chk" CHECK ("production"."recipe_version"."basis" in ('by_quantity', 'by_percentage')),
	CONSTRAINT "recipe_version_status_chk" CHECK ("production"."recipe_version"."status" in ('draft', 'published', 'retired')),
	CONSTRAINT "recipe_version_batch_chk" CHECK (("production"."recipe_version"."basis" = 'by_quantity') = ("production"."recipe_version"."batch_quantity" is not null)),
	CONSTRAINT "recipe_version_batch_quantity_chk" CHECK ("production"."recipe_version"."batch_quantity" > 0),
	CONSTRAINT "recipe_version_batch_unit_chk" CHECK ("production"."recipe_version"."batch_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
ALTER TABLE "production"."recipe_line" ADD CONSTRAINT "recipe_line_version_fk" FOREIGN KEY ("tenant_id","recipe_version_id","basis") REFERENCES "production"."recipe_version"("tenant_id","id","basis") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."recipe_output" ADD CONSTRAINT "recipe_output_version_fk" FOREIGN KEY ("tenant_id","recipe_version_id","basis") REFERENCES "production"."recipe_version"("tenant_id","id","basis") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."recipe_version" ADD CONSTRAINT "recipe_version_recipe_fk" FOREIGN KEY ("tenant_id","recipe_id") REFERENCES "production"."recipe"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_line_balance_uidx" ON "production"."recipe_line" USING btree ("tenant_id","recipe_version_id") WHERE "production"."recipe_line"."is_balance";--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_output_main_uidx" ON "production"."recipe_output" USING btree ("tenant_id","recipe_version_id") WHERE "production"."recipe_output"."role" = 'main';--> statement-breakpoint
CREATE INDEX "recipe_version_status_idx" ON "production"."recipe_version" USING btree ("tenant_id","status");