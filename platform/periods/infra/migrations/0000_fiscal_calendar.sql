CREATE TABLE "periods"."fiscal_period" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"fiscal_year_id" uuid NOT NULL,
	"period_kind" text DEFAULT 'regular' NOT NULL,
	"period_no" smallint NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	CONSTRAINT "fiscal_period_no" CHECK ("periods"."fiscal_period"."period_no" >= 1),
	CONSTRAINT "fiscal_period_bounds" CHECK ("periods"."fiscal_period"."ends_on" >= "periods"."fiscal_period"."starts_on"),
	CONSTRAINT "fiscal_period_status" CHECK ("periods"."fiscal_period"."status" in ('open', 'soft_closed', 'closed')),
	CONSTRAINT "fiscal_period_kind" CHECK ("periods"."fiscal_period"."period_kind" in ('regular', 'adjustment'))
);
--> statement-breakpoint
CREATE TABLE "periods"."fiscal_year" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"calendar_type" text DEFAULT 'monthly' NOT NULL,
	"label" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	CONSTRAINT "fiscal_year_bounds" CHECK ("periods"."fiscal_year"."ends_on" >= "periods"."fiscal_year"."starts_on"),
	CONSTRAINT "fiscal_year_label_not_blank" CHECK (char_length(btrim("periods"."fiscal_year"."label")) > 0)
);
--> statement-breakpoint
ALTER TABLE "periods"."fiscal_period" ADD CONSTRAINT "fiscal_period_fiscal_year_id_fiscal_year_id_fk" FOREIGN KEY ("fiscal_year_id") REFERENCES "periods"."fiscal_year"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_period_year_no" ON "periods"."fiscal_period" USING btree ("tenant_id","fiscal_year_id","period_kind","period_no");--> statement-breakpoint
CREATE INDEX "fiscal_period_company_dates" ON "periods"."fiscal_period" USING btree ("tenant_id","company_id","starts_on");--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_year_label" ON "periods"."fiscal_year" USING btree ("tenant_id","company_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_year_start" ON "periods"."fiscal_year" USING btree ("tenant_id","company_id","starts_on");