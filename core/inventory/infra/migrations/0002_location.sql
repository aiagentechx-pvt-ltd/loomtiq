CREATE TABLE "inventory"."location" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"parent_id" uuid,
	"location_type" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"path" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "location_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "location_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "location_type_chk" CHECK ("inventory"."location"."location_type" in ('storage', 'receiving', 'staging', 'production', 'quality', 'subcontractor', 'in_transit', 'supplier', 'customer', 'consumption', 'production_output', 'adjustment', 'scrap', 'opening')),
	CONSTRAINT "location_code_chk" CHECK ("inventory"."location"."code" ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$' and char_length("inventory"."location"."code") between 1 and 40),
	CONSTRAINT "location_name_chk" CHECK (char_length(btrim("inventory"."location"."name")) between 1 and 200),
	CONSTRAINT "location_path_len_chk" CHECK (char_length("inventory"."location"."path") between 1 and 400)
);
--> statement-breakpoint
ALTER TABLE "inventory"."location" ADD CONSTRAINT "location_parent_fk" FOREIGN KEY ("tenant_id","branch_id","parent_id") REFERENCES "inventory"."location"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "location_tenant_branch_path_lower_uidx" ON "inventory"."location" USING btree ("tenant_id","branch_id",lower("path"));--> statement-breakpoint
CREATE INDEX "location_tenant_branch_parent_idx" ON "inventory"."location" USING btree ("tenant_id","branch_id","parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "location_one_per_branch_type_uidx" ON "inventory"."location" USING btree ("tenant_id","branch_id","location_type") WHERE "inventory"."location"."location_type" in ('supplier', 'customer', 'consumption', 'production_output', 'adjustment', 'scrap', 'opening', 'in_transit');