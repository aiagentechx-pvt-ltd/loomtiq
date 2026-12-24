CREATE TABLE "integration"."connection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"adapter_key" text NOT NULL,
	"settings" jsonb NOT NULL,
	"sandbox" boolean NOT NULL,
	"state" text NOT NULL,
	"sends_in_parallel_max" integer NOT NULL,
	"retry_waits_minutes" integer[] NOT NULL,
	"adapter_timeout_seconds" integer NOT NULL,
	"unit_mappings_version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "connection_tenant_branch_uk" UNIQUE("tenant_id","branch_id"),
	CONSTRAINT "connection_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "connection_tenant_name_uk" UNIQUE("tenant_id","name"),
	CONSTRAINT "connection_name_chk" CHECK (char_length("integration"."connection"."name") between 1 and 80 and btrim("integration"."connection"."name") <> ''),
	CONSTRAINT "connection_adapter_key_chk" CHECK ("integration"."connection"."adapter_key" ~ '^[a-z0-9_]{1,40}$'),
	CONSTRAINT "connection_state_chk" CHECK ("integration"."connection"."state" in ('active', 'paused')),
	CONSTRAINT "connection_sends_in_parallel_max_chk" CHECK ("integration"."connection"."sends_in_parallel_max" between 1 and 10),
	CONSTRAINT "connection_retry_waits_count_chk" CHECK (cardinality("integration"."connection"."retry_waits_minutes") between 1 and 5),
	CONSTRAINT "connection_retry_waits_minutes_chk" CHECK (array_position("integration"."connection"."retry_waits_minutes", null) is null and 1 <= all ("integration"."connection"."retry_waits_minutes") and 1440 >= all ("integration"."connection"."retry_waits_minutes")),
	CONSTRAINT "connection_adapter_timeout_seconds_chk" CHECK ("integration"."connection"."adapter_timeout_seconds" between 5 and 600),
	CONSTRAINT "connection_unit_mappings_version_chk" CHECK ("integration"."connection"."unit_mappings_version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "integration"."flow" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"flow_key" text NOT NULL,
	"state" text NOT NULL,
	"switched_on_at" timestamp with time zone,
	CONSTRAINT "flow_connection_key_uk" UNIQUE("tenant_id","connection_id","flow_key"),
	CONSTRAINT "flow_key_chk" CHECK ("integration"."flow"."flow_key" in ('goods_receipt', 'production_issue', 'transfer', 'adjustment', 'status_change')),
	CONSTRAINT "flow_state_chk" CHECK ("integration"."flow"."state" in ('on', 'paused', 'off')),
	CONSTRAINT "flow_switched_on_chk" CHECK ("integration"."flow"."state" = 'off' or "integration"."flow"."switched_on_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "integration"."intake_cursor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"read_up_to" timestamp with time zone NOT NULL,
	CONSTRAINT "intake_cursor_connection_uk" UNIQUE("tenant_id","connection_id")
);
--> statement-breakpoint
CREATE TABLE "integration"."unit_mapping" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"set_version" integer NOT NULL,
	"unit_code" text NOT NULL,
	"external_unit_code" text NOT NULL,
	"decimals" integer NOT NULL,
	"saved_at" timestamp with time zone NOT NULL,
	"saved_by_id" uuid NOT NULL,
	"saved_by_name" text NOT NULL,
	CONSTRAINT "unit_mapping_version_unit_uk" UNIQUE("tenant_id","connection_id","set_version","unit_code"),
	CONSTRAINT "unit_mapping_set_version_chk" CHECK ("integration"."unit_mapping"."set_version" >= 1),
	CONSTRAINT "unit_mapping_unit_code_chk" CHECK ("integration"."unit_mapping"."unit_code" ~ '^[A-Za-z0-9]{1,10}$'),
	CONSTRAINT "unit_mapping_external_unit_code_chk" CHECK (char_length("integration"."unit_mapping"."external_unit_code") between 1 and 20 and btrim("integration"."unit_mapping"."external_unit_code") <> ''),
	CONSTRAINT "unit_mapping_decimals_chk" CHECK ("integration"."unit_mapping"."decimals" between 0 and 6)
);
--> statement-breakpoint
ALTER TABLE "integration"."flow" ADD CONSTRAINT "flow_connection_fk" FOREIGN KEY ("tenant_id","branch_id","connection_id") REFERENCES "integration"."connection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."intake_cursor" ADD CONSTRAINT "intake_cursor_connection_fk" FOREIGN KEY ("tenant_id","branch_id","connection_id") REFERENCES "integration"."connection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration"."unit_mapping" ADD CONSTRAINT "unit_mapping_connection_fk" FOREIGN KEY ("tenant_id","branch_id","connection_id") REFERENCES "integration"."connection"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;