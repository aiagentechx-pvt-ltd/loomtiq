CREATE TABLE "entitlement"."allocation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"product" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"allocated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "allocation_released_after_allocated" CHECK ("entitlement"."allocation"."released_at" is null or "entitlement"."allocation"."released_at" >= "entitlement"."allocation"."allocated_at"),
	CONSTRAINT "allocation_kind_not_blank" CHECK (char_length(btrim("entitlement"."allocation"."kind")) > 0),
	CONSTRAINT "allocation_subject_not_blank" CHECK (char_length(btrim("entitlement"."allocation"."subject")) > 0)
);
--> statement-breakpoint
CREATE TABLE "entitlement"."entitlement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"product" text NOT NULL,
	"plan_code" text NOT NULL,
	"features" text[] DEFAULT '{}'::text[] NOT NULL,
	"limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"valid_from" date,
	"valid_to" date,
	"state" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "entitlement_tenant_product" UNIQUE("tenant_id","product"),
	CONSTRAINT "entitlement_state" CHECK ("entitlement"."entitlement"."state" in ('active', 'suspended', 'expired')),
	CONSTRAINT "entitlement_limits_object" CHECK (jsonb_typeof("entitlement"."entitlement"."limits") = 'object'),
	CONSTRAINT "entitlement_valid_range" CHECK ("entitlement"."entitlement"."valid_to" is null or "entitlement"."entitlement"."valid_to" >= "entitlement"."entitlement"."valid_from"),
	CONSTRAINT "entitlement_default_or_dated" CHECK ("entitlement"."entitlement"."is_default" or "entitlement"."entitlement"."valid_from" is not null),
	CONSTRAINT "entitlement_product_not_blank" CHECK (char_length(btrim("entitlement"."entitlement"."product")) > 0),
	CONSTRAINT "entitlement_plan_not_blank" CHECK (char_length(btrim("entitlement"."entitlement"."plan_code")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "allocation_open_subject" ON "entitlement"."allocation" USING btree ("tenant_id","product","kind","subject") WHERE "entitlement"."allocation"."released_at" is null;--> statement-breakpoint
CREATE INDEX "allocation_open_kind" ON "entitlement"."allocation" USING btree ("tenant_id","product","kind") WHERE "entitlement"."allocation"."released_at" is null;