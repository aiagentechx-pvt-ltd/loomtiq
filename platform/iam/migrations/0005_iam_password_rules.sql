CREATE TABLE "iam"."password_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iam"."sign_in_attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"account_key" text NOT NULL,
	"ip" text NOT NULL,
	"user_agent" text,
	"user_id" uuid,
	"outcome" text NOT NULL,
	"category" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	"claimed_until" timestamp with time zone,
	"delivery_attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "sign_in_attempt_outcome" CHECK ("iam"."sign_in_attempt"."outcome" in ('success', 'failure', 'throttled'))
);
--> statement-breakpoint
ALTER TABLE "iam"."password_history" ADD CONSTRAINT "password_history_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "iam"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."password_history" ADD CONSTRAINT "password_history_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."sign_in_attempt" ADD CONSTRAINT "sign_in_attempt_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."sign_in_attempt" ADD CONSTRAINT "sign_in_attempt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "iam"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "password_history_user_idx" ON "iam"."password_history" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "sign_in_attempt_account_idx" ON "iam"."sign_in_attempt" USING btree ("organization_id","account_key","occurred_at");--> statement-breakpoint
CREATE INDEX "sign_in_attempt_customer_idx" ON "iam"."sign_in_attempt" USING btree ("organization_id","outcome","occurred_at");--> statement-breakpoint
CREATE INDEX "sign_in_attempt_ip_idx" ON "iam"."sign_in_attempt" USING btree ("ip","occurred_at");--> statement-breakpoint
CREATE INDEX "sign_in_attempt_outbox_idx" ON "iam"."sign_in_attempt" USING btree ("delivered_at","occurred_at");--> statement-breakpoint
CREATE INDEX "sign_in_attempt_occurred_idx" ON "iam"."sign_in_attempt" USING btree ("occurred_at");