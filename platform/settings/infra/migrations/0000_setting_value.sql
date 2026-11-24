CREATE TABLE "settings"."setting_value" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"group_key" text NOT NULL,
	"attribute_key" text NOT NULL,
	"subject_key" text DEFAULT '' NOT NULL,
	"scope_level" text NOT NULL,
	"scope_unit_id" uuid NOT NULL,
	"value" jsonb NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	CONSTRAINT "setting_value_range_chk" CHECK ("settings"."setting_value"."valid_to" is null or "settings"."setting_value"."valid_to" >= "settings"."setting_value"."valid_from"),
	CONSTRAINT "setting_value_tenant_scope_chk" CHECK (("settings"."setting_value"."scope_level" = 'tenant') = ("settings"."setting_value"."scope_unit_id" = "settings"."setting_value"."tenant_id"))
);
--> statement-breakpoint
CREATE INDEX "setting_value_lookup_idx" ON "settings"."setting_value" USING btree ("tenant_id","group_key","subject_key","scope_unit_id");