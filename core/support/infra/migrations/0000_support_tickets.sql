CREATE TABLE "support"."ticket" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"number" text NOT NULL,
	"employee_code" text NOT NULL,
	"employee_name" text NOT NULL,
	"branch_id" uuid,
	"module" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"priority" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"screen" text,
	"record_ref" text,
	"request_id" text,
	CONSTRAINT "ticket_category_chk" CHECK ("support"."ticket"."category" in ('application-issue', 'transaction-error', 'access', 'how-to', 'other')),
	CONSTRAINT "ticket_priority_chk" CHECK ("support"."ticket"."priority" in ('low', 'medium', 'high', 'critical')),
	CONSTRAINT "ticket_status_chk" CHECK ("support"."ticket"."status" in ('open', 'in-progress', 'resolved', 'closed')),
	CONSTRAINT "ticket_description_chk" CHECK (char_length("support"."ticket"."description") between 10 and 4000)
);
--> statement-breakpoint
CREATE TABLE "support"."ticket_counter" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"series" text NOT NULL,
	"last_value" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "support"."ticket_history" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"ticket_id" uuid NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"by_name" text NOT NULL,
	CONSTRAINT "ticket_history_status_chk" CHECK ("support"."ticket_history"."status" in ('open', 'in-progress', 'resolved', 'closed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_tenant_number_uidx" ON "support"."ticket" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_tenant_id_uidx" ON "support"."ticket" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE INDEX "ticket_tenant_created_by_idx" ON "support"."ticket" USING btree ("tenant_id","created_by","created_at");--> statement-breakpoint
CREATE INDEX "ticket_tenant_status_idx" ON "support"."ticket" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_counter_tenant_series_uidx" ON "support"."ticket_counter" USING btree ("tenant_id","series");--> statement-breakpoint
CREATE INDEX "ticket_history_ticket_idx" ON "support"."ticket_history" USING btree ("tenant_id","ticket_id","created_at");
--> statement-breakpoint
-- The policy statements are the output of rowLevelSecuritySql({ schema: 'support',
-- table, ownership: 'tenant' }) from platform/tenancy. Tickets are tenant-owned: who sees which
-- ticket is the list query's job.
alter table "support"."ticket" enable row level security;
--> statement-breakpoint
alter table "support"."ticket" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "support"."ticket"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "support"."ticket_history" enable row level security;
--> statement-breakpoint
alter table "support"."ticket_history" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "support"."ticket_history"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "support"."ticket_counter" enable row level security;
--> statement-breakpoint
alter table "support"."ticket_counter" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "support"."ticket_counter"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
