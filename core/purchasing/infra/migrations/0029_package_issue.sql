CREATE TABLE "purchasing"."goods_receipt_package_issue" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"expected_receipt_unit_id" uuid NOT NULL,
	"reason_code" text NOT NULL,
	"photo_attachment_ids" uuid[] NOT NULL,
	"flagged_at" timestamp with time zone NOT NULL,
	"flagged_by_id" uuid NOT NULL,
	"flagged_by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_package_issue_reason_chk" CHECK (char_length("purchasing"."goods_receipt_package_issue"."reason_code") between 1 and 40),
	CONSTRAINT "goods_receipt_package_issue_photos_chk" CHECK (cardinality("purchasing"."goods_receipt_package_issue"."photo_attachment_ids") <= 5)
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_package_issue" ADD CONSTRAINT "goods_receipt_package_issue_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_package_issue" ADD CONSTRAINT "goods_receipt_package_issue_unit_fk" FOREIGN KEY ("tenant_id","branch_id","expected_receipt_unit_id") REFERENCES "purchasing"."expected_receipt_unit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_receipt_package_issue_receipt_idx" ON "purchasing"."goods_receipt_package_issue" USING btree ("tenant_id","goods_receipt_id");