CREATE TABLE "purchasing"."goods_receipt_discrepancy_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_discrepancy_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	CONSTRAINT "goods_receipt_discrepancy_photo_uk" UNIQUE("tenant_id","goods_receipt_discrepancy_id","attachment_id")
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_discrepancy_photo" ADD CONSTRAINT "goods_receipt_discrepancy_photo_discrepancy_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_discrepancy_id") REFERENCES "purchasing"."goods_receipt_discrepancy"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;