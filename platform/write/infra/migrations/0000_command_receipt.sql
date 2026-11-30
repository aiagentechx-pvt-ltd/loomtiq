CREATE TABLE "write"."command_receipt" (
	"tenant_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"command_type" text NOT NULL,
	"payload_hash" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "command_receipt_tenant_id_command_id_pk" PRIMARY KEY("tenant_id","command_id")
);
--> statement-breakpoint
CREATE INDEX "command_receipt_created_at_idx" ON "write"."command_receipt" USING btree ("created_at");