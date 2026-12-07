CREATE TABLE "gate"."gate_visit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"vehicle_ref" text NOT NULL,
	"driver_name" text NOT NULL,
	"gate_in_at" timestamp with time zone NOT NULL,
	"gate_out_at" timestamp with time zone,
	"recorded_by_id" uuid NOT NULL,
	"recorded_by_name" text NOT NULL,
	CONSTRAINT "gate_visit_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "gate_visit_gate_out_chk" CHECK ("gate"."gate_visit"."gate_out_at" is null or "gate"."gate_visit"."gate_out_at" >= "gate"."gate_visit"."gate_in_at")
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_visit_expected_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_visit_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"on_site" boolean DEFAULT true NOT NULL,
	CONSTRAINT "gate_visit_expected_receipt_uk" UNIQUE("tenant_id","gate_visit_id","expected_receipt_id")
);
--> statement-breakpoint
ALTER TABLE "gate"."gate_visit_expected_receipt" ADD CONSTRAINT "gate_visit_expected_receipt_visit_fk" FOREIGN KEY ("tenant_id","branch_id","gate_visit_id") REFERENCES "gate"."gate_visit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_visit_expected_receipt_on_site_uidx" ON "gate"."gate_visit_expected_receipt" USING btree ("tenant_id","expected_receipt_id") WHERE "gate"."gate_visit_expected_receipt"."on_site";