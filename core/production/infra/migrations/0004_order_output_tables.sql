CREATE TABLE "production"."production_order_output" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"output_number" integer NOT NULL,
	"role" text NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"expected_value" numeric(20, 6) NOT NULL,
	"expected_unit" text NOT NULL,
	"packed_recipe_version_id" uuid,
	"packed_recipe_basis" text GENERATED ALWAYS AS (case when "production"."production_order_output"."packed_recipe_version_id" is not null then 'by_quantity' end) STORED,
	CONSTRAINT "production_order_output_number_uk" UNIQUE("tenant_id","order_id","output_number"),
	CONSTRAINT "production_order_output_number_role_uk" UNIQUE("tenant_id","order_id","output_number","role"),
	CONSTRAINT "production_order_output_item_uk" UNIQUE NULLS NOT DISTINCT("tenant_id","order_id","item_id","variant_id"),
	CONSTRAINT "production_order_output_number_chk" CHECK ("production"."production_order_output"."output_number" >= 1),
	CONSTRAINT "production_order_output_role_chk" CHECK ("production"."production_order_output"."role" in ('main', 'co_product', 'by_product', 'packed')),
	CONSTRAINT "production_order_output_expected_chk" CHECK ("production"."production_order_output"."expected_value" >= 0),
	CONSTRAINT "production_order_output_expected_unit_chk" CHECK ("production"."production_order_output"."expected_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "production_order_output_pieces_chk" CHECK ("production"."production_order_output"."role" <> 'packed' or ("production"."production_order_output"."expected_value" >= 1 and "production"."production_order_output"."expected_value" = trunc("production"."production_order_output"."expected_value"))),
	CONSTRAINT "production_order_output_packed_recipe_chk" CHECK ("production"."production_order_output"."role" = 'packed' or "production"."production_order_output"."packed_recipe_version_id" is null)
);
--> statement-breakpoint
CREATE TABLE "production"."production_order_status_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"reason_code" text,
	"movement_id" uuid,
	"final_figures" jsonb,
	"created_by_name" text NOT NULL,
	CONSTRAINT "production_order_status_event_from_chk" CHECK ("production"."production_order_status_event"."from_status" in ('draft', 'released', 'in_progress', 'completed', 'closed', 'cancelled')),
	CONSTRAINT "production_order_status_event_to_chk" CHECK ("production"."production_order_status_event"."to_status" in ('draft', 'released', 'in_progress', 'completed', 'closed', 'cancelled')),
	CONSTRAINT "production_order_status_event_reason_chk" CHECK ("production"."production_order_status_event"."reason" in ('saved', 'released', 'first_issue', 'first_dispensing', 'first_output', 'completed', 'closed', 'cancelled', 'posting_reversed')),
	CONSTRAINT "production_order_status_event_reason_status_chk" CHECK ("production"."production_order_status_event"."to_status" = case when "production"."production_order_status_event"."reason" = 'saved' then 'draft' when "production"."production_order_status_event"."reason" in ('first_issue', 'first_dispensing', 'first_output') then 'in_progress' when "production"."production_order_status_event"."reason" = 'posting_reversed' then "production"."production_order_status_event"."from_status" else "production"."production_order_status_event"."reason" end),
	CONSTRAINT "production_order_status_event_first_chk" CHECK (("production"."production_order_status_event"."from_status" is null) = ("production"."production_order_status_event"."reason" = 'saved')),
	CONSTRAINT "production_order_status_event_reason_code_given_chk" CHECK (("production"."production_order_status_event"."reason_code" is not null) = ("production"."production_order_status_event"."reason" in ('cancelled', 'posting_reversed'))),
	CONSTRAINT "production_order_status_event_reason_code_chk" CHECK ("production"."production_order_status_event"."reason_code" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "production_order_status_event_movement_chk" CHECK (("production"."production_order_status_event"."movement_id" is not null) = ("production"."production_order_status_event"."reason" in ('first_issue', 'first_dispensing', 'first_output', 'posting_reversed'))),
	CONSTRAINT "production_order_status_event_figures_chk" CHECK (("production"."production_order_status_event"."final_figures" is not null) = ("production"."production_order_status_event"."reason" = 'closed') and jsonb_typeof("production"."production_order_status_event"."final_figures") = 'object')
);
--> statement-breakpoint
ALTER TABLE "production"."production_order_line" DROP CONSTRAINT "production_order_line_packed_output_chk";--> statement-breakpoint
ALTER TABLE "production"."production_order_line" ADD COLUMN "packed_output_role" text GENERATED ALWAYS AS (case when "production"."production_order_line"."packed_output_number" is not null then 'packed' end) STORED;--> statement-breakpoint
ALTER TABLE "production"."production_order_output" ADD CONSTRAINT "production_order_output_order_fk" FOREIGN KEY ("tenant_id","branch_id","order_id") REFERENCES "production"."production_order"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."production_order_output" ADD CONSTRAINT "production_order_output_packed_recipe_version_fk" FOREIGN KEY ("tenant_id","packed_recipe_version_id","packed_recipe_basis") REFERENCES "production"."recipe_version"("tenant_id","id","basis") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production"."production_order_status_event" ADD CONSTRAINT "production_order_status_event_order_fk" FOREIGN KEY ("tenant_id","branch_id","order_id") REFERENCES "production"."production_order"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "production_order_output_main_uidx" ON "production"."production_order_output" USING btree ("tenant_id","order_id") WHERE "production"."production_order_output"."role" = 'main';--> statement-breakpoint
CREATE INDEX "production_order_status_event_order_idx" ON "production"."production_order_status_event" USING btree ("tenant_id","order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_order_status_event_to_uidx" ON "production"."production_order_status_event" USING btree ("tenant_id","order_id","to_status") WHERE "production"."production_order_status_event"."reason" <> 'posting_reversed';--> statement-breakpoint
ALTER TABLE "production"."production_order_line" ADD CONSTRAINT "production_order_line_packed_output_fk" FOREIGN KEY ("tenant_id","order_id","packed_output_number","packed_output_role") REFERENCES "production"."production_order_output"("tenant_id","order_id","output_number","role") ON DELETE restrict ON UPDATE no action;