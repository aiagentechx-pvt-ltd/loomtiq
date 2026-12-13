CREATE TABLE "purchasing"."gate_pass" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"number" text NOT NULL,
	"pass_code" text NOT NULL,
	"vehicle_ref" text NOT NULL,
	"driver_name" text NOT NULL,
	"seal_ref" text,
	"issued_by_kind" text NOT NULL,
	"issued_by_id" uuid NOT NULL,
	"issued_by_name" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	CONSTRAINT "gate_pass_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "gate_pass_pass_code_chk" CHECK ("purchasing"."gate_pass"."pass_code" = lower("purchasing"."gate_pass"."pass_code") and char_length("purchasing"."gate_pass"."pass_code") = 39),
	CONSTRAINT "gate_pass_vehicle_ref_chk" CHECK (char_length("purchasing"."gate_pass"."vehicle_ref") between 1 and 30),
	CONSTRAINT "gate_pass_driver_name_chk" CHECK (char_length("purchasing"."gate_pass"."driver_name") between 1 and 80),
	CONSTRAINT "gate_pass_seal_ref_chk" CHECK ("purchasing"."gate_pass"."seal_ref" is null or char_length("purchasing"."gate_pass"."seal_ref") between 1 and 100),
	CONSTRAINT "gate_pass_issued_by_kind_chk" CHECK ("purchasing"."gate_pass"."issued_by_kind" in ('buyer', 'supplier'))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."gate_pass" ADD CONSTRAINT "gate_pass_expected_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_pass_expected_receipt_uidx" ON "purchasing"."gate_pass" USING btree ("tenant_id","expected_receipt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gate_pass_tenant_number_uidx" ON "purchasing"."gate_pass" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "gate_pass_tenant_pass_code_uidx" ON "purchasing"."gate_pass" USING btree ("tenant_id","pass_code");