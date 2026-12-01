CREATE TABLE "inventory"."movement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"movement_type" text NOT NULL,
	"command_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"source_document_type" text,
	"source_document_id" uuid,
	"source_document_code" text,
	"reason_code" text,
	"note" text,
	"disposition_id" uuid,
	"posted_by_name" text NOT NULL,
	"reversal_of" uuid,
	CONSTRAINT "movement_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "movement_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "movement_tenant_command_id_uk" UNIQUE("tenant_id","command_id"),
	CONSTRAINT "movement_type_chk" CHECK ("inventory"."movement"."movement_type" in ('receipt', 'put_away', 'transfer', 'adjustment', 'status_change'))
);
--> statement-breakpoint
CREATE TABLE "inventory"."movement_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"movement_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"from_stock_key_id" uuid NOT NULL,
	"to_stock_key_id" uuid NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"base_quantity" numeric(20, 6) NOT NULL,
	"conversion_tier" text NOT NULL,
	"conversion_factor" numeric(28, 12) NOT NULL,
	CONSTRAINT "movement_line_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "movement_line_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "movement_line_number_uk" UNIQUE("tenant_id","branch_id","movement_id","line_number"),
	CONSTRAINT "movement_line_number_chk" CHECK ("inventory"."movement_line"."line_number" >= 1),
	CONSTRAINT "movement_line_keys_differ_chk" CHECK ("inventory"."movement_line"."from_stock_key_id" <> "inventory"."movement_line"."to_stock_key_id"),
	CONSTRAINT "movement_line_quantity_value_chk" CHECK ("inventory"."movement_line"."quantity_value" > 0),
	CONSTRAINT "movement_line_base_quantity_chk" CHECK ("inventory"."movement_line"."base_quantity" > 0),
	CONSTRAINT "movement_line_conversion_tier_chk" CHECK ("inventory"."movement_line"."conversion_tier" in ('same', 'standard', 'item')),
	CONSTRAINT "movement_line_conversion_factor_chk" CHECK ("inventory"."movement_line"."conversion_factor" > 0)
);
--> statement-breakpoint
CREATE TABLE "inventory"."tracking_policy" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"item_id" uuid NOT NULL,
	"inspection_required" boolean DEFAULT false NOT NULL,
	CONSTRAINT "tracking_policy_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "tracking_policy_tenant_item_id_uk" UNIQUE("tenant_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "inventory"."movement" ADD CONSTRAINT "movement_reversal_of_fk" FOREIGN KEY ("tenant_id","branch_id","reversal_of") REFERENCES "inventory"."movement"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movement_line" ADD CONSTRAINT "movement_line_movement_fk" FOREIGN KEY ("tenant_id","branch_id","movement_id") REFERENCES "inventory"."movement"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movement_line" ADD CONSTRAINT "movement_line_from_stock_key_fk" FOREIGN KEY ("tenant_id","from_stock_key_id","branch_id") REFERENCES "inventory"."stock_key"("tenant_id","id","branch_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."movement_line" ADD CONSTRAINT "movement_line_to_stock_key_fk" FOREIGN KEY ("tenant_id","to_stock_key_id","branch_id") REFERENCES "inventory"."stock_key"("tenant_id","id","branch_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."tracking_policy" ADD CONSTRAINT "tracking_policy_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "movement_tenant_branch_posted_at_idx" ON "inventory"."movement" USING btree ("tenant_id","branch_id","posted_at");--> statement-breakpoint
CREATE INDEX "movement_line_to_stock_key_idx" ON "inventory"."movement_line" USING btree ("tenant_id","to_stock_key_id");--> statement-breakpoint
CREATE INDEX "movement_line_from_stock_key_idx" ON "inventory"."movement_line" USING btree ("tenant_id","from_stock_key_id");