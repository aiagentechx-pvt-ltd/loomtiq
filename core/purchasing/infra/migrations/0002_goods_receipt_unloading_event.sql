CREATE TABLE "purchasing"."goods_receipt_unloading_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"action" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"reason" text,
	"by_id" uuid NOT NULL,
	"by_name" text NOT NULL,
	CONSTRAINT "goods_receipt_unloading_event_action_chk" CHECK ("purchasing"."goods_receipt_unloading_event"."action" in ('start', 'pause', 'resume', 'complete')),
	CONSTRAINT "goods_receipt_unloading_event_reason_chk" CHECK (("purchasing"."goods_receipt_unloading_event"."reason" is not null) = ("purchasing"."goods_receipt_unloading_event"."action" = 'pause'))
);
--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipt_unloading_event" ADD CONSTRAINT "goods_receipt_unloading_event_receipt_fk" FOREIGN KEY ("tenant_id","branch_id","goods_receipt_id") REFERENCES "purchasing"."goods_receipt"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;