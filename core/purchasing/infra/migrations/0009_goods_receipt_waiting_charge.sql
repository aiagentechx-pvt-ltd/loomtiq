CREATE TABLE "purchasing"."goods_receipt_waiting_charge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"gate_visit_id" uuid NOT NULL,
	"gate_in_at" timestamp with time zone NOT NULL,
	"unloading_started_at" timestamp with time zone NOT NULL,
	"waiting_seconds" integer NOT NULL,
	"free_minutes" integer NOT NULL,
	"chargeable_minutes" integer NOT NULL,
	"rate_amount" numeric(20, 4) NOT NULL,
	"rate_currency" char(3) NOT NULL,
	"amount_amount" numeric(20, 4) NOT NULL,
	"amount_currency" char(3) NOT NULL,
	CONSTRAINT "goods_receipt_waiting_charge_visit_uk" UNIQUE("tenant_id","gate_visit_id"),
	CONSTRAINT "goods_receipt_waiting_charge_not_negative_chk" CHECK ("purchasing"."goods_receipt_waiting_charge"."waiting_seconds" >= 0 and "purchasing"."goods_receipt_waiting_charge"."free_minutes" >= 0 and "purchasing"."goods_receipt_waiting_charge"."chargeable_minutes" >= 0 and "purchasing"."goods_receipt_waiting_charge"."rate_amount" >= 0 and "purchasing"."goods_receipt_waiting_charge"."amount_amount" >= 0),
	CONSTRAINT "goods_receipt_waiting_charge_currency_chk" CHECK ("purchasing"."goods_receipt_waiting_charge"."rate_currency" = "purchasing"."goods_receipt_waiting_charge"."amount_currency"),
	CONSTRAINT "goods_receipt_waiting_charge_rate_currency_upper" CHECK ("purchasing"."goods_receipt_waiting_charge"."rate_currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_waiting_charge" ADD CONSTRAINT "goods_receipt_waiting_charge_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;