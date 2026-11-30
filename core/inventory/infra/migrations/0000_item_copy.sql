CREATE TABLE "inventory"."item_copy" (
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
	"round_mode" text NOT NULL,
	"active" boolean NOT NULL,
	CONSTRAINT "item_copy_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "item_copy_base_decimals_chk" CHECK ("inventory"."item_copy"."base_decimals" between 0 and 6),
	CONSTRAINT "item_copy_round_mode_chk" CHECK ("inventory"."item_copy"."round_mode" in ('half-up', 'half-even'))
);
--> statement-breakpoint
CREATE TABLE "inventory"."item_variant_copy" (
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
	"active" boolean NOT NULL,
	CONSTRAINT "item_variant_copy_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "item_variant_copy_tenant_item_id_uk" UNIQUE("tenant_id","item_id","id")
);
--> statement-breakpoint
ALTER TABLE "inventory"."item_variant_copy" ADD CONSTRAINT "item_variant_copy_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;