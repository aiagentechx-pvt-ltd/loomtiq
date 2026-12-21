CREATE TABLE "quality"."characteristic_result" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"characteristic_code" text NOT NULL,
	"value" numeric(20, 6) NOT NULL,
	"unit" text NOT NULL,
	"recorded_by_name" text NOT NULL,
	CONSTRAINT "characteristic_result_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id")
);
--> statement-breakpoint
CREATE TABLE "quality"."defect_record" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"defect_code" text NOT NULL,
	"severity_class" text NOT NULL,
	"along_value" numeric(20, 6),
	"along_unit" text,
	"zone" text,
	"recorded_by_name" text NOT NULL,
	CONSTRAINT "defect_record_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "defect_record_along_chk" CHECK (("quality"."defect_record"."along_value" is null) = ("quality"."defect_record"."along_unit" is null))
);
--> statement-breakpoint
CREATE TABLE "quality"."inspection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"standard_code" text NOT NULL,
	"standard_version" integer NOT NULL,
	"pack_version" text NOT NULL,
	"method_key" text NOT NULL,
	"method_version" integer NOT NULL,
	"minimum_units" integer NOT NULL,
	"params_snapshot" text NOT NULL,
	"state" text NOT NULL,
	"started_by_name" text NOT NULL,
	CONSTRAINT "inspection_tenant_request_uk" UNIQUE("tenant_id","request_id"),
	CONSTRAINT "inspection_tenant_branch_id_request_uk" UNIQUE("tenant_id","branch_id","id","request_id"),
	CONSTRAINT "inspection_state_chk" CHECK ("quality"."inspection"."state" in ('open', 'finished')),
	CONSTRAINT "inspection_minimum_units_chk" CHECK ("quality"."inspection"."minimum_units" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quality"."inspection_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"stock_key_id" text NOT NULL,
	"label" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	"position" integer NOT NULL,
	"state" text NOT NULL,
	CONSTRAINT "inspection_unit_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "inspection_unit_inspection_stock_key_uk" UNIQUE("tenant_id","inspection_id","stock_key_id"),
	CONSTRAINT "inspection_unit_state_chk" CHECK ("quality"."inspection_unit"."state" in ('open', 'finished')),
	CONSTRAINT "inspection_unit_quantity_chk" CHECK ("quality"."inspection_unit"."quantity_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "quality"."result_void" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"characteristic_result_id" uuid,
	"defect_record_id" uuid,
	"reason" text NOT NULL,
	"voided_by_name" text NOT NULL,
	CONSTRAINT "result_void_characteristic_result_uk" UNIQUE("tenant_id","characteristic_result_id"),
	CONSTRAINT "result_void_defect_record_uk" UNIQUE("tenant_id","defect_record_id"),
	CONSTRAINT "result_void_one_line_chk" CHECK (("quality"."result_void"."characteristic_result_id" is null) <> ("quality"."result_void"."defect_record_id" is null))
);
--> statement-breakpoint
ALTER TABLE "quality"."characteristic_result" ADD CONSTRAINT "characteristic_result_unit_fk" FOREIGN KEY ("tenant_id","branch_id","unit_id") REFERENCES "quality"."inspection_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."defect_record" ADD CONSTRAINT "defect_record_unit_fk" FOREIGN KEY ("tenant_id","branch_id","unit_id") REFERENCES "quality"."inspection_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."inspection" ADD CONSTRAINT "inspection_request_fk" FOREIGN KEY ("tenant_id","branch_id","request_id") REFERENCES "quality"."inspection_request"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."inspection_unit" ADD CONSTRAINT "inspection_unit_inspection_fk" FOREIGN KEY ("tenant_id","branch_id","inspection_id","request_id") REFERENCES "quality"."inspection"("tenant_id","branch_id","id","request_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."result_void" ADD CONSTRAINT "result_void_characteristic_result_fk" FOREIGN KEY ("tenant_id","branch_id","characteristic_result_id") REFERENCES "quality"."characteristic_result"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality"."result_void" ADD CONSTRAINT "result_void_defect_record_fk" FOREIGN KEY ("tenant_id","branch_id","defect_record_id") REFERENCES "quality"."defect_record"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "characteristic_result_unit_idx" ON "quality"."characteristic_result" USING btree ("tenant_id","unit_id");--> statement-breakpoint
CREATE INDEX "defect_record_unit_idx" ON "quality"."defect_record" USING btree ("tenant_id","unit_id");--> statement-breakpoint
CREATE INDEX "inspection_unit_inspection_idx" ON "quality"."inspection_unit" USING btree ("tenant_id","inspection_id");