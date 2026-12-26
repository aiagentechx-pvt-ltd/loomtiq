CREATE TABLE "gate"."gate_dock_slot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"dock_door_id" uuid NOT NULL,
	"slot_date" date NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"status" text NOT NULL,
	"booked_by_id" uuid NOT NULL,
	"booked_by_name" text NOT NULL,
	"arrived_visit_id" uuid,
	CONSTRAINT "gate_dock_slot_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "gate_dock_slot_status_chk" CHECK ("gate"."gate_dock_slot"."status" in ('booked', 'cancelled', 'arrived')),
	CONSTRAINT "gate_dock_slot_start_chk" CHECK ("gate"."gate_dock_slot"."start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "gate_dock_slot_end_chk" CHECK ("gate"."gate_dock_slot"."end_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "gate_dock_slot_window_chk" CHECK ("gate"."gate_dock_slot"."end_time" > "gate"."gate_dock_slot"."start_time"),
	CONSTRAINT "gate_dock_slot_arrived_chk" CHECK (("gate"."gate_dock_slot"."status" = 'arrived') = ("gate"."gate_dock_slot"."arrived_visit_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_dock_slot_expected_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_dock_slot_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"open" boolean DEFAULT true NOT NULL,
	CONSTRAINT "gate_dock_slot_expected_receipt_uk" UNIQUE("tenant_id","gate_dock_slot_id","expected_receipt_id")
);
--> statement-breakpoint
ALTER TABLE "gate"."gate_dock_slot" ADD CONSTRAINT "gate_dock_slot_door_fk" FOREIGN KEY ("tenant_id","branch_id","dock_door_id") REFERENCES "gate"."gate_dock_door"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate"."gate_dock_slot" ADD CONSTRAINT "gate_dock_slot_visit_fk" FOREIGN KEY ("tenant_id","branch_id","arrived_visit_id") REFERENCES "gate"."gate_visit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate"."gate_dock_slot_expected_receipt" ADD CONSTRAINT "gate_dock_slot_expected_receipt_slot_fk" FOREIGN KEY ("tenant_id","branch_id","gate_dock_slot_id") REFERENCES "gate"."gate_dock_slot"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gate_dock_slot_schedule_idx" ON "gate"."gate_dock_slot" USING btree ("tenant_id","branch_id","slot_date","dock_door_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gate_dock_slot_receipt_open_uidx" ON "gate"."gate_dock_slot_expected_receipt" USING btree ("tenant_id","expected_receipt_id") WHERE "gate"."gate_dock_slot_expected_receipt"."open";