CREATE TABLE "quality"."supplier_period_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"supplier_period_stat_id" uuid
);
--> statement-breakpoint
CREATE TABLE "quality"."supplier_period_stat" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"item_class" text,
	"month" date NOT NULL,
	"headline_measure_code" text,
	"lots_inspected" integer NOT NULL,
	"lots_rejected" integer NOT NULL,
	"lots_decided" integer NOT NULL,
	"lots_passed_first_time" integer NOT NULL,
	"lots_scored" integer NOT NULL,
	"score_total" numeric(20, 6) NOT NULL,
	CONSTRAINT "supplier_period_stat_uk" UNIQUE NULLS NOT DISTINCT("tenant_id","branch_id","supplier_id","item_class","month","headline_measure_code"),
	CONSTRAINT "supplier_period_stat_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "supplier_period_stat_month_chk" CHECK (extract(day from "quality"."supplier_period_stat"."month") = 1),
	CONSTRAINT "supplier_period_stat_lots_chk" CHECK (least("quality"."supplier_period_stat"."lots_inspected", "quality"."supplier_period_stat"."lots_rejected", "quality"."supplier_period_stat"."lots_passed_first_time", "quality"."supplier_period_stat"."lots_scored") >= 0
        and "quality"."supplier_period_stat"."lots_passed_first_time" <= "quality"."supplier_period_stat"."lots_decided")
);
--> statement-breakpoint
ALTER TABLE "quality"."supplier_period_event" ADD CONSTRAINT "supplier_period_event_stat_fk" FOREIGN KEY ("tenant_id","branch_id","supplier_period_stat_id") REFERENCES "quality"."supplier_period_stat"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_period_event_occurred_at_idx" ON "quality"."supplier_period_event" USING btree ("tenant_id","occurred_at");--> statement-breakpoint
CREATE INDEX "supplier_period_event_stat_idx" ON "quality"."supplier_period_event" USING btree ("tenant_id","branch_id","supplier_period_stat_id");