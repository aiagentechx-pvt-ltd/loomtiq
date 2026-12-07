CREATE TABLE "purchasing"."supplier_waiting_terms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"free_minutes" integer NOT NULL,
	"rate_amount" numeric(20, 4) NOT NULL,
	"rate_currency" char(3) NOT NULL,
	CONSTRAINT "supplier_waiting_terms_supplier_uk" UNIQUE("tenant_id","branch_id","supplier_id"),
	CONSTRAINT "supplier_waiting_terms_free_minutes_chk" CHECK ("purchasing"."supplier_waiting_terms"."free_minutes" between 0 and 1440),
	CONSTRAINT "supplier_waiting_terms_rate_chk" CHECK ("purchasing"."supplier_waiting_terms"."rate_amount" >= 0),
	CONSTRAINT "supplier_waiting_terms_rate_currency_upper" CHECK ("purchasing"."supplier_waiting_terms"."rate_currency" ~ '^[A-Z]{3}$')
);
