CREATE TABLE "quality"."outbox_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"event_name" text NOT NULL,
	"request_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "outbox_event_once_uk" UNIQUE("tenant_id","request_id","event_name"),
	CONSTRAINT "outbox_event_name_chk" CHECK ("quality"."outbox_event"."event_name" in ('quality.lot_result_recorded.v1', 'quality.disposition_posted.v1'))
);
--> statement-breakpoint
ALTER TABLE "quality"."outbox_event" ADD CONSTRAINT "outbox_event_request_fk" FOREIGN KEY ("tenant_id","branch_id","request_id") REFERENCES "quality"."inspection_request"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbox_event_created_at_idx" ON "quality"."outbox_event" USING btree ("tenant_id","created_at","id");