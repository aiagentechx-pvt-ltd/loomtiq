CREATE TABLE "audit"."audit_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"change_set_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_label" text NOT NULL,
	"branch_id" uuid,
	"module" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"field_name" text NOT NULL,
	"before_value" jsonb,
	"after_value" jsonb,
	CONSTRAINT "audit_entry_actor_type" CHECK ("audit"."audit_entry"."actor_type" in ('user', 'integrator')),
	CONSTRAINT "audit_entry_action" CHECK ("audit"."audit_entry"."action" in ('insert', 'update', 'delete')),
	CONSTRAINT "audit_entry_actor_label_not_blank" CHECK (char_length(btrim("audit"."audit_entry"."actor_label")) > 0),
	CONSTRAINT "audit_entry_module_not_blank" CHECK (char_length(btrim("audit"."audit_entry"."module")) > 0),
	CONSTRAINT "audit_entry_entity_not_blank" CHECK (char_length(btrim("audit"."audit_entry"."entity")) > 0),
	CONSTRAINT "audit_entry_field_not_blank" CHECK (char_length(btrim("audit"."audit_entry"."field_name")) > 0)
);
--> statement-breakpoint
CREATE INDEX "audit_entry_record_history" ON "audit"."audit_entry" USING btree ("tenant_id","module","entity","entity_id","occurred_at" desc,"id" desc);--> statement-breakpoint
CREATE INDEX "audit_entry_change_set" ON "audit"."audit_entry" USING btree ("tenant_id","change_set_id");