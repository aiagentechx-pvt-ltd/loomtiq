CREATE TABLE "inventory"."handling_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"type_key" text NOT NULL,
	"parent_handling_unit_id" uuid,
	CONSTRAINT "handling_unit_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "handling_unit_tenant_code_uk" UNIQUE("tenant_id","code"),
	CONSTRAINT "handling_unit_code_chk" CHECK (char_length("inventory"."handling_unit"."code") between 1 and 100),
	CONSTRAINT "handling_unit_type_key_chk" CHECK ("inventory"."handling_unit"."type_key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "handling_unit_parent_not_self_chk" CHECK ("inventory"."handling_unit"."parent_handling_unit_id" is null or "inventory"."handling_unit"."parent_handling_unit_id" <> "inventory"."handling_unit"."id")
);
--> statement-breakpoint
ALTER TABLE "inventory"."handling_unit" ADD CONSTRAINT "handling_unit_parent_fk" FOREIGN KEY ("tenant_id","parent_handling_unit_id") REFERENCES "inventory"."handling_unit"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "handling_unit_tenant_parent_idx" ON "inventory"."handling_unit" USING btree ("tenant_id","parent_handling_unit_id");--> statement-breakpoint
ALTER TABLE "inventory"."stock_key" ADD CONSTRAINT "stock_key_handling_unit_fk" FOREIGN KEY ("tenant_id","handling_unit_id") REFERENCES "inventory"."handling_unit"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."attribute_value" ADD CONSTRAINT "attribute_value_handling_unit_fk" FOREIGN KEY ("tenant_id","handling_unit_id") REFERENCES "inventory"."handling_unit"("tenant_id","id") ON DELETE restrict ON UPDATE no action;