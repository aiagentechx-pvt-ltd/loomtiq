CREATE TABLE "gate"."gate_visit_check" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_visit_id" uuid NOT NULL,
	"check_key" text NOT NULL,
	"passed" boolean NOT NULL,
	CONSTRAINT "gate_visit_check_uk" UNIQUE("tenant_id","gate_visit_id","check_key"),
	CONSTRAINT "gate_visit_check_key_chk" CHECK ("gate"."gate_visit_check"."check_key" in ('seal_intact', 'documents_present', 'vehicle_clean', 'driver_ready'))
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_visit_photo" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_visit_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	CONSTRAINT "gate_visit_photo_uk" UNIQUE("tenant_id","gate_visit_id","attachment_id")
);
--> statement-breakpoint
ALTER TABLE "gate"."gate_visit_check" ADD CONSTRAINT "gate_visit_check_visit_fk" FOREIGN KEY ("tenant_id","branch_id","gate_visit_id") REFERENCES "gate"."gate_visit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit_photo" ADD CONSTRAINT "gate_visit_photo_visit_fk" FOREIGN KEY ("tenant_id","branch_id","gate_visit_id") REFERENCES "gate"."gate_visit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;