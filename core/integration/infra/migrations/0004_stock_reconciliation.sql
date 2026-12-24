CREATE TABLE "integration"."stock_check" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"trigger" text NOT NULL,
	"compared" integer NOT NULL,
	"matched" integer NOT NULL,
	"mismatched" integer NOT NULL,
	"in_flight" integer NOT NULL,
	"unit_differs" integer NOT NULL,
	"only_here" integer NOT NULL,
	"only_there" integer NOT NULL,
	CONSTRAINT "stock_check_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "stock_check_trigger_chk" CHECK ("integration"."stock_check"."trigger" in ('scheduled', 'person')),
	CONSTRAINT "stock_check_counts_chk" CHECK (least("integration"."stock_check"."matched", "integration"."stock_check"."mismatched", "integration"."stock_check"."in_flight", "integration"."stock_check"."unit_differs", "integration"."stock_check"."only_here", "integration"."stock_check"."only_there") >= 0),
	CONSTRAINT "stock_check_compared_chk" CHECK ("integration"."stock_check"."compared" = "integration"."stock_check"."matched" + "integration"."stock_check"."mismatched" + "integration"."stock_check"."in_flight" + "integration"."stock_check"."unit_differs" + "integration"."stock_check"."only_here" + "integration"."stock_check"."only_there")
);
--> statement-breakpoint
CREATE TABLE "integration"."stock_check_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"check_id" uuid NOT NULL,
	"item_code" text NOT NULL,
	"location_code" text NOT NULL,
	"here_value" numeric(20, 6),
	"here_unit" text,
	"there_value" numeric(20, 6),
	"there_unit" text,
	"difference_value" numeric(20, 6),
	"result" text NOT NULL,
	CONSTRAINT "stock_check_line_item_code_chk" CHECK (char_length("integration"."stock_check_line"."item_code") between 1 and 40 and btrim("integration"."stock_check_line"."item_code") <> ''),
	CONSTRAINT "stock_check_line_location_code_chk" CHECK (char_length("integration"."stock_check_line"."location_code") between 1 and 40 and btrim("integration"."stock_check_line"."location_code") <> ''),
	CONSTRAINT "stock_check_line_result_chk" CHECK ("integration"."stock_check_line"."result" in ('mismatched', 'in_flight', 'unit_differs', 'only_here', 'only_there')),
	CONSTRAINT "stock_check_line_here_pair_chk" CHECK (("integration"."stock_check_line"."here_value" is null) = ("integration"."stock_check_line"."here_unit" is null)),
	CONSTRAINT "stock_check_line_there_pair_chk" CHECK (("integration"."stock_check_line"."there_value" is null) = ("integration"."stock_check_line"."there_unit" is null)),
	CONSTRAINT "stock_check_line_here_unit_chk" CHECK ("integration"."stock_check_line"."here_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "stock_check_line_there_unit_chk" CHECK ("integration"."stock_check_line"."there_unit" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "stock_check_line_there_chk" CHECK ("integration"."stock_check_line"."there_value" >= 0),
	CONSTRAINT "stock_check_line_sides_chk" CHECK (case "integration"."stock_check_line"."result"
        when 'only_here' then "integration"."stock_check_line"."here_value" is not null and "integration"."stock_check_line"."there_value" is null
        when 'only_there' then "integration"."stock_check_line"."here_value" is null and "integration"."stock_check_line"."there_value" is not null
        when 'in_flight' then "integration"."stock_check_line"."here_value" is not null or "integration"."stock_check_line"."there_value" is not null
        else "integration"."stock_check_line"."here_value" is not null and "integration"."stock_check_line"."there_value" is not null
          and ("integration"."stock_check_line"."difference_value" is null) = ("integration"."stock_check_line"."result" = 'unit_differs') end),
	CONSTRAINT "stock_check_line_difference_chk" CHECK (("integration"."stock_check_line"."difference_value" is not null) = ("integration"."stock_check_line"."here_unit" is not distinct from "integration"."stock_check_line"."there_unit")),
	CONSTRAINT "stock_check_line_difference_value_chk" CHECK ("integration"."stock_check_line"."difference_value" = "integration"."stock_check_line"."here_value" - "integration"."stock_check_line"."there_value" and "integration"."stock_check_line"."difference_value" <> 0)
);
--> statement-breakpoint
CREATE TABLE "integration"."stock_snapshot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"file_name" text NOT NULL,
	"row_count" integer NOT NULL,
	"imported_at" timestamp with time zone NOT NULL,
	"imported_by_id" uuid NOT NULL,
	"imported_by_name" text NOT NULL,
	CONSTRAINT "stock_snapshot_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "stock_snapshot_file_name_chk" CHECK (char_length("integration"."stock_snapshot"."file_name") between 1 and 200 and btrim("integration"."stock_snapshot"."file_name") <> ''),
	CONSTRAINT "stock_snapshot_row_count_chk" CHECK ("integration"."stock_snapshot"."row_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "integration"."stock_snapshot_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"item_code" text NOT NULL,
	"location_code" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	CONSTRAINT "stock_snapshot_line_item_code_chk" CHECK (char_length("integration"."stock_snapshot_line"."item_code") between 1 and 40 and btrim("integration"."stock_snapshot_line"."item_code") <> ''),
	CONSTRAINT "stock_snapshot_line_location_code_chk" CHECK (char_length("integration"."stock_snapshot_line"."location_code") between 1 and 40 and btrim("integration"."stock_snapshot_line"."location_code") <> ''),
	CONSTRAINT "stock_snapshot_line_row_number_chk" CHECK ("integration"."stock_snapshot_line"."row_number" >= 1),
	CONSTRAINT "stock_snapshot_line_quantity_chk" CHECK ("integration"."stock_snapshot_line"."quantity_value" >= 0),
	CONSTRAINT "stock_snapshot_line_unit_chk" CHECK ("integration"."stock_snapshot_line"."quantity_unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
ALTER TABLE "integration"."stock_check" ADD CONSTRAINT "stock_check_connection_fk" FOREIGN KEY ("tenant_id","branch_id","connection_id") REFERENCES "integration"."connection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."stock_check" ADD CONSTRAINT "stock_check_snapshot_fk" FOREIGN KEY ("tenant_id","branch_id","snapshot_id") REFERENCES "integration"."stock_snapshot"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."stock_check_line" ADD CONSTRAINT "stock_check_line_check_fk" FOREIGN KEY ("tenant_id","branch_id","check_id") REFERENCES "integration"."stock_check"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."stock_snapshot" ADD CONSTRAINT "stock_snapshot_connection_fk" FOREIGN KEY ("tenant_id","branch_id","connection_id") REFERENCES "integration"."connection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."stock_snapshot_line" ADD CONSTRAINT "stock_snapshot_line_snapshot_fk" FOREIGN KEY ("tenant_id","branch_id","snapshot_id") REFERENCES "integration"."stock_snapshot"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_check_latest_idx" ON "integration"."stock_check" USING btree ("tenant_id","connection_id","checked_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "stock_check_line_item_location_uidx" ON "integration"."stock_check_line" USING btree ("tenant_id","check_id",lower("item_code"),lower("location_code"));--> statement-breakpoint
CREATE INDEX "stock_snapshot_latest_idx" ON "integration"."stock_snapshot" USING btree ("tenant_id","connection_id","imported_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "stock_snapshot_line_item_location_uidx" ON "integration"."stock_snapshot_line" USING btree ("tenant_id","snapshot_id",lower("item_code"),lower("location_code"));