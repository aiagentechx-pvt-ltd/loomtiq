CREATE TABLE "gate"."gate_dock_door" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	CONSTRAINT "gate_dock_door_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "gate_dock_door_status_chk" CHECK ("gate"."gate_dock_door"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "gate"."gate_visit_door" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"gate_visit_id" uuid NOT NULL,
	"dock_door_id" uuid NOT NULL,
	"assigned_by_id" uuid NOT NULL,
	"assigned_by_name" text NOT NULL,
	"assigned_at" timestamp with time zone NOT NULL,
	"on_door" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gate"."gate_visit_door" ADD CONSTRAINT "gate_visit_door_visit_fk" FOREIGN KEY ("tenant_id","branch_id","gate_visit_id") REFERENCES "gate"."gate_visit"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit_door" ADD CONSTRAINT "gate_visit_door_door_fk" FOREIGN KEY ("tenant_id","branch_id","dock_door_id") REFERENCES "gate"."gate_dock_door"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_dock_door_code_uidx" ON "gate"."gate_dock_door" USING btree ("tenant_id","branch_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "gate_visit_door_one_vehicle_uidx" ON "gate"."gate_visit_door" USING btree ("tenant_id","dock_door_id") WHERE "gate"."gate_visit_door"."on_door";--> statement-breakpoint
CREATE UNIQUE INDEX "gate_visit_door_current_uidx" ON "gate"."gate_visit_door" USING btree ("tenant_id","gate_visit_id") WHERE "gate"."gate_visit_door"."on_door";--> statement-breakpoint
CREATE INDEX "gate_visit_door_visit_idx" ON "gate"."gate_visit_door" USING btree ("tenant_id","gate_visit_id");