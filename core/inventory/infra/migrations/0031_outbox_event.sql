CREATE TABLE "inventory"."outbox_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"event_name" text NOT NULL,
	"movement_id" uuid NOT NULL,
	"ordering_key" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "outbox_event_once_uk" UNIQUE("tenant_id","movement_id","event_name"),
	CONSTRAINT "outbox_event_name_chk" CHECK ("inventory"."outbox_event"."event_name" in ('inventory.stock_moved.v1', 'inventory.status_changed.v1'))
);
--> statement-breakpoint
ALTER TABLE "inventory"."outbox_event" ADD CONSTRAINT "outbox_event_movement_fk" FOREIGN KEY ("tenant_id","branch_id","movement_id") REFERENCES "inventory"."movement"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbox_event_created_at_idx" ON "inventory"."outbox_event" USING btree ("tenant_id","created_at","id");