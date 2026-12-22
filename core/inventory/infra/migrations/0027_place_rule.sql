CREATE TABLE "inventory"."place_rule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"zone_key" text,
	"capacity_units" integer,
	CONSTRAINT "place_rule_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "place_rule_tenant_location_uk" UNIQUE("tenant_id","location_id"),
	CONSTRAINT "place_rule_zone_key_chk" CHECK ("inventory"."place_rule"."zone_key" is null or "inventory"."place_rule"."zone_key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "place_rule_capacity_chk" CHECK ("inventory"."place_rule"."capacity_units" is null or "inventory"."place_rule"."capacity_units" > 0)
);
--> statement-breakpoint
ALTER TABLE "inventory"."place_rule" ADD CONSTRAINT "place_rule_location_fk" FOREIGN KEY ("tenant_id","branch_id","location_id") REFERENCES "inventory"."location"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "place_rule_tenant_branch_idx" ON "inventory"."place_rule" USING btree ("tenant_id","branch_id");