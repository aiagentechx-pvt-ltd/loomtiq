CREATE TABLE "purchasing"."expected_receipt_line_progress" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"expected_receipt_line_id" uuid NOT NULL,
	"declared_value" numeric(20, 6) NOT NULL,
	"received_value" numeric(20, 6) NOT NULL,
	"closed_value" numeric(20, 6) NOT NULL,
	"still_expected_value" numeric(20, 6) NOT NULL,
	"unit" text NOT NULL,
	"kept_open_since" date,
	CONSTRAINT "expected_receipt_line_progress_line_uk" UNIQUE("tenant_id","expected_receipt_line_id"),
	CONSTRAINT "expected_receipt_line_progress_declared_chk" CHECK ("purchasing"."expected_receipt_line_progress"."declared_value" >= 0),
	CONSTRAINT "expected_receipt_line_progress_received_chk" CHECK ("purchasing"."expected_receipt_line_progress"."received_value" >= 0),
	CONSTRAINT "expected_receipt_line_progress_closed_chk" CHECK ("purchasing"."expected_receipt_line_progress"."closed_value" >= 0),
	CONSTRAINT "expected_receipt_line_progress_still_expected_chk" CHECK ("purchasing"."expected_receipt_line_progress"."still_expected_value" between 0 and "purchasing"."expected_receipt_line_progress"."declared_value"),
	CONSTRAINT "expected_receipt_line_progress_unit_chk" CHECK ("purchasing"."expected_receipt_line_progress"."unit" ~ '^[A-Za-z0-9]{1,10}$')
);
--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line_progress" ADD CONSTRAINT "expected_receipt_line_progress_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_id") REFERENCES "purchasing"."expected_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."expected_receipt_line_progress" ADD CONSTRAINT "expected_receipt_line_progress_line_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_line_id") REFERENCES "purchasing"."expected_receipt_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expected_receipt_line_progress_receipt_idx" ON "purchasing"."expected_receipt_line_progress" USING btree ("tenant_id","expected_receipt_id");