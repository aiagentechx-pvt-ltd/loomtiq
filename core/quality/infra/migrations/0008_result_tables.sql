CREATE TABLE "quality"."disposition_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"disposition_id" uuid NOT NULL,
	"stock_key_id" text NOT NULL,
	"handling_unit_code" text NOT NULL,
	"action" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	CONSTRAINT "disposition_line_disposition_stock_key_uk" UNIQUE("tenant_id","disposition_id","stock_key_id"),
	CONSTRAINT "disposition_line_action_chk" CHECK ("quality"."disposition_line"."action" in ('release', 'reject')),
	CONSTRAINT "disposition_line_quantity_chk" CHECK ("quality"."disposition_line"."quantity_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "quality"."lot_result" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"verdict" text NOT NULL,
	"grade" text,
	"units_inspected" integer NOT NULL,
	"finished_by_name" text NOT NULL,
	CONSTRAINT "lot_result_tenant_inspection_uk" UNIQUE("tenant_id","inspection_id"),
	CONSTRAINT "lot_result_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "lot_result_verdict_chk" CHECK ("quality"."lot_result"."verdict" in ('pass', 'within_tolerance', 'fail')),
	CONSTRAINT "lot_result_units_inspected_chk" CHECK ("quality"."lot_result"."units_inspected" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quality"."result_measure" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_result_id" uuid,
	"lot_result_id" uuid,
	"code" text NOT NULL,
	"value" numeric(20, 6) NOT NULL,
	"unit" text,
	"decimals" integer NOT NULL,
	"limit_value" numeric(20, 6),
	CONSTRAINT "result_measure_unit_result_code_uk" UNIQUE("tenant_id","unit_result_id","code"),
	CONSTRAINT "result_measure_lot_result_code_uk" UNIQUE("tenant_id","lot_result_id","code"),
	CONSTRAINT "result_measure_one_owner_chk" CHECK (("quality"."result_measure"."unit_result_id" is null) <> ("quality"."result_measure"."lot_result_id" is null)),
	CONSTRAINT "result_measure_decimals_chk" CHECK ("quality"."result_measure"."decimals" between 0 and 6)
);
--> statement-breakpoint
CREATE TABLE "quality"."unit_result" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"verdict" text NOT NULL,
	"grade" text,
	"finished_by_name" text NOT NULL,
	CONSTRAINT "unit_result_tenant_unit_uk" UNIQUE("tenant_id","unit_id"),
	CONSTRAINT "unit_result_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "unit_result_verdict_chk" CHECK ("quality"."unit_result"."verdict" in ('pass', 'within_tolerance', 'fail'))
);
--> statement-breakpoint
ALTER TABLE "quality"."disposition_line" ADD CONSTRAINT "disposition_line_disposition_fk" FOREIGN KEY ("tenant_id","branch_id","disposition_id") REFERENCES "quality"."disposition"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."lot_result" ADD CONSTRAINT "lot_result_inspection_fk" FOREIGN KEY ("tenant_id","branch_id","inspection_id") REFERENCES "quality"."inspection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."result_measure" ADD CONSTRAINT "result_measure_unit_result_fk" FOREIGN KEY ("tenant_id","branch_id","unit_result_id") REFERENCES "quality"."unit_result"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."result_measure" ADD CONSTRAINT "result_measure_lot_result_fk" FOREIGN KEY ("tenant_id","branch_id","lot_result_id") REFERENCES "quality"."lot_result"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."unit_result" ADD CONSTRAINT "unit_result_unit_fk" FOREIGN KEY ("tenant_id","branch_id","unit_id") REFERENCES "quality"."inspection_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;