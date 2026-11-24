CREATE TABLE "org"."cost_centre" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"description" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"must_be_chosen_on" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "cost_centre_tenant_id_uk" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "org"."cost_centre_mapping" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"cost_centre_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	CONSTRAINT "cost_centre_mapping_range_chk" CHECK ("org"."cost_centre_mapping"."valid_to" is null or "org"."cost_centre_mapping"."valid_to" >= "org"."cost_centre_mapping"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "org"."cost_centre_mapping" ADD CONSTRAINT "cost_centre_mapping_cost_centre_fk" FOREIGN KEY ("tenant_id","cost_centre_id") REFERENCES "org"."cost_centre"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org"."cost_centre_mapping" ADD CONSTRAINT "cost_centre_mapping_unit_fk" FOREIGN KEY ("tenant_id","unit_id") REFERENCES "org"."unit"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cost_centre_tenant_code_lower_uidx" ON "org"."cost_centre" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE INDEX "cost_centre_mapping_tenant_cc_idx" ON "org"."cost_centre_mapping" USING btree ("tenant_id","cost_centre_id");--> statement-breakpoint
CREATE INDEX "cost_centre_mapping_tenant_unit_idx" ON "org"."cost_centre_mapping" USING btree ("tenant_id","unit_id");
--> statement-breakpoint
-- The same cost centre cannot be mapped to the same unit twice on overlapping dates.
-- The extension comes from migration 0005. Ranges are half-open, as for unit links.
alter table "org"."cost_centre_mapping" add constraint "cost_centre_mapping_no_overlap" exclude using gist (
  "tenant_id" with =,
  "cost_centre_id" with =,
  "unit_id" with =,
  daterange("valid_from", "valid_to", '[)') with &&
);
--> statement-breakpoint
alter table "org"."cost_centre" enable row level security;
--> statement-breakpoint
alter table "org"."cost_centre" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."cost_centre"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "org"."cost_centre_mapping" enable row level security;
--> statement-breakpoint
alter table "org"."cost_centre_mapping" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "org"."cost_centre_mapping"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
