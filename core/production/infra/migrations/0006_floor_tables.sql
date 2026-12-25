CREATE TABLE "production"."production_order_deviation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_line_id" uuid NOT NULL,
	"side" text NOT NULL,
	"deviation_number" integer NOT NULL,
	"limit_value" numeric(20, 6) NOT NULL,
	"limit_unit" text NOT NULL,
	"reason" text NOT NULL,
	"created_by_name" text NOT NULL,
	CONSTRAINT "production_order_deviation_number_uk" UNIQUE("tenant_id","order_line_id","side","deviation_number"),
	CONSTRAINT "production_order_deviation_side_chk" CHECK ("production"."production_order_deviation"."side" in ('lower', 'upper')),
	CONSTRAINT "production_order_deviation_number_chk" CHECK ("production"."production_order_deviation"."deviation_number" >= 1),
	CONSTRAINT "production_order_deviation_limit_chk" CHECK ("production"."production_order_deviation"."limit_value" > 0 or ("production"."production_order_deviation"."side" = 'lower' and "production"."production_order_deviation"."limit_value" = 0)),
	CONSTRAINT "production_order_deviation_limit_unit_chk" CHECK ("production"."production_order_deviation"."limit_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "production_order_deviation_reason_chk" CHECK (char_length("production"."production_order_deviation"."reason") between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "production"."production_order_dispensing" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_line_id" uuid NOT NULL,
	"stock_key_id" uuid NOT NULL,
	"lot_id" uuid,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"movement_id" uuid NOT NULL,
	"reverses_id" uuid,
	"is_reversal" boolean GENERATED ALWAYS AS ("production"."production_order_dispensing"."reverses_id" is not null) STORED NOT NULL,
	"reversed_is_reversal" boolean GENERATED ALWAYS AS (case when "production"."production_order_dispensing"."reverses_id" is not null then false end) STORED,
	"created_by_name" text NOT NULL,
	CONSTRAINT "production_order_dispensing_reversible_uk" UNIQUE("tenant_id","branch_id","order_id","order_line_id","id","is_reversal","stock_key_id","quantity_value","quantity_unit"),
	CONSTRAINT "production_order_dispensing_reverses_uk" UNIQUE("tenant_id","reverses_id"),
	CONSTRAINT "production_order_dispensing_quantity_chk" CHECK ("production"."production_order_dispensing"."quantity_value" > 0),
	CONSTRAINT "production_order_dispensing_quantity_unit_chk" CHECK ("production"."production_order_dispensing"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
ALTER TABLE "production"."production_order_deviation" ADD CONSTRAINT "production_order_deviation_line_fk" FOREIGN KEY ("tenant_id","branch_id","order_id","order_line_id") REFERENCES "production"."production_order_line"("tenant_id","branch_id","order_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."production_order_dispensing" ADD CONSTRAINT "production_order_dispensing_line_fk" FOREIGN KEY ("tenant_id","branch_id","order_id","order_line_id") REFERENCES "production"."production_order_line"("tenant_id","branch_id","order_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."production_order_dispensing" ADD CONSTRAINT "production_order_dispensing_reverses_fk" FOREIGN KEY ("tenant_id","branch_id","order_id","order_line_id","reverses_id","reversed_is_reversal","stock_key_id","quantity_value","quantity_unit") REFERENCES "production"."production_order_dispensing"("tenant_id","branch_id","order_id","order_line_id","id","is_reversal","stock_key_id","quantity_value","quantity_unit") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_order_deviation_line_idx" ON "production"."production_order_deviation" USING btree ("tenant_id","order_id","order_line_id");