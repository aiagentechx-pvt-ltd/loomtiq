CREATE TABLE "inventory"."reservation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"material_request_line_id" uuid NOT NULL,
	"stock_key_id" uuid NOT NULL,
	"reserved_base" numeric(20, 6) NOT NULL,
	"consumed_base" numeric(20, 6) DEFAULT '0' NOT NULL,
	"released_base" numeric(20, 6) DEFAULT '0' NOT NULL,
	"policy_id" text NOT NULL,
	"policy_version" integer NOT NULL,
	"reserved_by_name" text NOT NULL,
	CONSTRAINT "reservation_reserved_base_chk" CHECK ("inventory"."reservation"."reserved_base" > 0),
	CONSTRAINT "reservation_consumed_base_chk" CHECK ("inventory"."reservation"."consumed_base" >= 0),
	CONSTRAINT "reservation_released_base_chk" CHECK ("inventory"."reservation"."released_base" >= 0),
	CONSTRAINT "reservation_total_chk" CHECK ("inventory"."reservation"."consumed_base" + "inventory"."reservation"."released_base" <= "inventory"."reservation"."reserved_base"),
	CONSTRAINT "reservation_policy_version_chk" CHECK ("inventory"."reservation"."policy_version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "inventory"."reservation" ADD CONSTRAINT "reservation_request_line_fk" FOREIGN KEY ("tenant_id","branch_id","material_request_line_id") REFERENCES "inventory"."material_request_line"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."reservation" ADD CONSTRAINT "reservation_stock_key_fk" FOREIGN KEY ("tenant_id","stock_key_id","branch_id") REFERENCES "inventory"."stock_key"("tenant_id","id","branch_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reservation_tenant_branch_stock_key_idx" ON "inventory"."reservation" USING btree ("tenant_id","branch_id","stock_key_id");--> statement-breakpoint
CREATE INDEX "reservation_tenant_request_line_idx" ON "inventory"."reservation" USING btree ("tenant_id","material_request_line_id");