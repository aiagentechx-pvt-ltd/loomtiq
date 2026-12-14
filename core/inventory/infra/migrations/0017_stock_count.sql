CREATE TABLE "inventory"."stock_count" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" text NOT NULL,
	"state" text NOT NULL,
	"blind" boolean NOT NULL,
	"opened_on" date NOT NULL,
	"frozen_at" timestamp with time zone NOT NULL,
	"opened_by_name" text NOT NULL,
	"finished_at" timestamp with time zone,
	"finished_by_name" text,
	"posted_on" date,
	"posted_at" timestamp with time zone,
	"posted_by_name" text,
	"posted_movement_ids" uuid[] DEFAULT '{}' NOT NULL,
	"cancel_reason_code" text,
	"note" text,
	CONSTRAINT "stock_count_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "stock_count_state_chk" CHECK ("inventory"."stock_count"."state" in ('counting', 'review', 'posted', 'cancelled')),
	CONSTRAINT "stock_count_cancel_reason_chk" CHECK (("inventory"."stock_count"."state" = 'cancelled') = ("inventory"."stock_count"."cancel_reason_code" is not null)),
	CONSTRAINT "stock_count_posted_chk" CHECK (("inventory"."stock_count"."state" = 'posted') = ("inventory"."stock_count"."posted_on" is not null and "inventory"."stock_count"."posted_at" is not null and "inventory"."stock_count"."posted_by_name" is not null)),
	CONSTRAINT "stock_count_posted_movements_chk" CHECK ("inventory"."stock_count"."state" = 'posted' or cardinality("inventory"."stock_count"."posted_movement_ids") = 0),
	CONSTRAINT "stock_count_finished_chk" CHECK ("inventory"."stock_count"."state" not in ('review', 'posted') or "inventory"."stock_count"."finished_at" is not null),
	CONSTRAINT "stock_count_note_chk" CHECK ("inventory"."stock_count"."note" is null or char_length("inventory"."stock_count"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "inventory"."stock_count_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_count_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	CONSTRAINT "stock_count_item_uk" UNIQUE("tenant_id","stock_count_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "inventory"."stock_count_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_count_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"stock_key_id" uuid NOT NULL,
	"expected_base" numeric(20, 6) NOT NULL,
	"counted_value" numeric(20, 6),
	"counted_unit" text,
	"counted_base" numeric(20, 6),
	"counted_by_id" uuid,
	"counted_by_name" text,
	"counted_at" timestamp with time zone,
	CONSTRAINT "stock_count_line_number_uk" UNIQUE("tenant_id","branch_id","stock_count_id","line_no"),
	CONSTRAINT "stock_count_line_stock_key_uk" UNIQUE("tenant_id","stock_count_id","stock_key_id"),
	CONSTRAINT "stock_count_line_number_chk" CHECK ("inventory"."stock_count_line"."line_no" >= 1),
	CONSTRAINT "stock_count_line_expected_base_chk" CHECK ("inventory"."stock_count_line"."expected_base" > 0),
	CONSTRAINT "stock_count_line_counted_chk" CHECK (("inventory"."stock_count_line"."counted_value" is null) = ("inventory"."stock_count_line"."counted_unit" is null) and ("inventory"."stock_count_line"."counted_value" is null) = ("inventory"."stock_count_line"."counted_base" is null) and ("inventory"."stock_count_line"."counted_value" is null) = ("inventory"."stock_count_line"."counted_by_id" is null) and ("inventory"."stock_count_line"."counted_value" is null) = ("inventory"."stock_count_line"."counted_by_name" is null) and ("inventory"."stock_count_line"."counted_value" is null) = ("inventory"."stock_count_line"."counted_at" is null) and ("inventory"."stock_count_line"."counted_value" is null or ("inventory"."stock_count_line"."counted_value" >= 0 and "inventory"."stock_count_line"."counted_base" >= 0)))
);
--> statement-breakpoint
CREATE TABLE "inventory"."stock_count_location" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_count_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"named" boolean NOT NULL,
	"freezing" boolean NOT NULL,
	CONSTRAINT "stock_count_location_place_uk" UNIQUE("tenant_id","stock_count_id","location_id")
);
--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_item" ADD CONSTRAINT "stock_count_item_count_fk" FOREIGN KEY ("tenant_id","branch_id","stock_count_id") REFERENCES "inventory"."stock_count"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_item" ADD CONSTRAINT "stock_count_item_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_line" ADD CONSTRAINT "stock_count_line_count_fk" FOREIGN KEY ("tenant_id","branch_id","stock_count_id") REFERENCES "inventory"."stock_count"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_line" ADD CONSTRAINT "stock_count_line_stock_key_fk" FOREIGN KEY ("tenant_id","stock_key_id","branch_id") REFERENCES "inventory"."stock_key"("tenant_id","id","branch_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_location" ADD CONSTRAINT "stock_count_location_count_fk" FOREIGN KEY ("tenant_id","branch_id","stock_count_id") REFERENCES "inventory"."stock_count"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_count_location" ADD CONSTRAINT "stock_count_location_location_fk" FOREIGN KEY ("tenant_id","branch_id","location_id") REFERENCES "inventory"."location"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_count_tenant_number_uidx" ON "inventory"."stock_count" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "stock_count_tenant_branch_state_idx" ON "inventory"."stock_count" USING btree ("tenant_id","branch_id","state");--> statement-breakpoint
CREATE INDEX "stock_count_location_freezing_idx" ON "inventory"."stock_count_location" USING btree ("tenant_id","location_id") WHERE "inventory"."stock_count_location"."freezing";