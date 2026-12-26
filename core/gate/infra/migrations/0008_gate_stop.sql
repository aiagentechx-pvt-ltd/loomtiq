CREATE TABLE "gate"."gate_stop" (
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
	"status" text NOT NULL,
	"reason_code" text NOT NULL,
	"note" text,
	"stopped_by_id" uuid NOT NULL,
	"stopped_by_name" text NOT NULL,
	"stopped_at" timestamp with time zone NOT NULL,
	"decided_by_id" uuid,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"decision_reason_code" text,
	"decision_note" text,
	CONSTRAINT "gate_stop_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "gate_stop_status_chk" CHECK ("gate"."gate_stop"."status" in ('held', 'let_in', 'turned_away')),
	CONSTRAINT "gate_stop_held_chk" CHECK ("gate"."gate_stop"."status" <> 'held' or num_nonnulls("gate"."gate_stop"."decided_by_id", "gate"."gate_stop"."decided_by_name", "gate"."gate_stop"."decided_at", "gate"."gate_stop"."decision_reason_code", "gate"."gate_stop"."decision_note") = 0),
	CONSTRAINT "gate_stop_decided_chk" CHECK ("gate"."gate_stop"."status" = 'held' or ("gate"."gate_stop"."decided_by_id" is not null and "gate"."gate_stop"."decided_by_name" is not null and "gate"."gate_stop"."decided_at" is not null and "gate"."gate_stop"."decided_at" >= "gate"."gate_stop"."stopped_at")),
	CONSTRAINT "gate_stop_turned_away_chk" CHECK ("gate"."gate_stop"."status" <> 'turned_away' or "gate"."gate_stop"."decision_reason_code" is not null)
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_stop_expected_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_stop_id" uuid NOT NULL,
	"expected_receipt_id" uuid NOT NULL,
	"open" boolean DEFAULT true NOT NULL,
	CONSTRAINT "gate_stop_expected_receipt_uk" UNIQUE("tenant_id","gate_stop_id","expected_receipt_id")
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_stop_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_stop_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	CONSTRAINT "gate_stop_photo_uk" UNIQUE("tenant_id","gate_stop_id","attachment_id")
);
--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "gate_stop_id" uuid;--> statement-breakpoint
ALTER TABLE "gate"."gate_stop_expected_receipt" ADD CONSTRAINT "gate_stop_expected_receipt_stop_fk" FOREIGN KEY ("tenant_id","branch_id","gate_stop_id") REFERENCES "gate"."gate_stop"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate"."gate_stop_photo" ADD CONSTRAINT "gate_stop_photo_stop_fk" FOREIGN KEY ("tenant_id","branch_id","gate_stop_id") REFERENCES "gate"."gate_stop"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gate_stop_status_idx" ON "gate"."gate_stop" USING btree ("tenant_id","branch_id","status","stopped_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "gate_stop_expected_receipt_open_uidx" ON "gate"."gate_stop_expected_receipt" USING btree ("tenant_id","expected_receipt_id") WHERE "gate"."gate_stop_expected_receipt"."open";--> statement-breakpoint
CREATE INDEX "gate_stop_expected_receipt_receipt_idx" ON "gate"."gate_stop_expected_receipt" USING btree ("tenant_id","expected_receipt_id");--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_gate_stop_fk" FOREIGN KEY ("tenant_id","branch_id","gate_stop_id") REFERENCES "gate"."gate_stop"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_visit_gate_stop_uidx" ON "gate"."gate_visit" USING btree ("tenant_id","gate_stop_id") WHERE "gate"."gate_visit"."gate_stop_id" is not null;