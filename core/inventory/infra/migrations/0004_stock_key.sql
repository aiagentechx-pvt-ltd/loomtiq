CREATE TABLE "inventory"."stock_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"location_id" uuid NOT NULL,
	"lot_id" uuid,
	"serial_id" uuid,
	"handling_unit_id" uuid,
	"segment_id" uuid,
	"status" text NOT NULL,
	"status_reason" text,
	"owner_kind" text DEFAULT 'own' NOT NULL,
	"owner_party_id" uuid,
	CONSTRAINT "stock_key_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "stock_key_tenant_id_branch_id_uk" UNIQUE("tenant_id","id","branch_id"),
	CONSTRAINT "stock_key_identity_uk" UNIQUE NULLS NOT DISTINCT("tenant_id","branch_id","item_id","variant_id","location_id","lot_id","serial_id","handling_unit_id","status","status_reason","owner_kind","owner_party_id","segment_id"),
	CONSTRAINT "stock_key_status_chk" CHECK ("inventory"."stock_key"."status" in ('available', 'quality_hold', 'blocked', 'damaged')),
	CONSTRAINT "stock_key_status_reason_chk" CHECK ("inventory"."stock_key"."status_reason" is null or "inventory"."stock_key"."status_reason" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "stock_key_owner_kind_chk" CHECK ("inventory"."stock_key"."owner_kind" in ('own', 'vendor_consigned', 'customer_supplied')),
	CONSTRAINT "stock_key_owner_party_chk" CHECK (("inventory"."stock_key"."owner_kind" = 'own' and "inventory"."stock_key"."owner_party_id" is null) or ("inventory"."stock_key"."owner_kind" <> 'own' and "inventory"."stock_key"."owner_party_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "inventory"."stock_key" ADD CONSTRAINT "stock_key_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_key" ADD CONSTRAINT "stock_key_variant_fk" FOREIGN KEY ("tenant_id","item_id","variant_id") REFERENCES "inventory"."item_variant_copy"("tenant_id","item_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."stock_key" ADD CONSTRAINT "stock_key_location_fk" FOREIGN KEY ("tenant_id","branch_id","location_id") REFERENCES "inventory"."location"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_key_item_variant_idx" ON "inventory"."stock_key" USING btree ("tenant_id","item_id","variant_id");--> statement-breakpoint
CREATE INDEX "stock_key_location_idx" ON "inventory"."stock_key" USING btree ("tenant_id","location_id");