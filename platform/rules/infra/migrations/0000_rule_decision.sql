CREATE TABLE "rules"."rule_decision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"decision_key" text NOT NULL,
	"version" integer NOT NULL,
	"effective_from" date NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_decision_tenant_key_version" UNIQUE("tenant_id","decision_key","version"),
	CONSTRAINT "rule_decision_tenant_key_effective" UNIQUE("tenant_id","decision_key","effective_from"),
	CONSTRAINT "rule_decision_version_positive" CHECK ("rules"."rule_decision"."version" >= 1),
	CONSTRAINT "rule_decision_key_not_blank" CHECK (char_length(btrim("rules"."rule_decision"."decision_key")) > 0)
);
