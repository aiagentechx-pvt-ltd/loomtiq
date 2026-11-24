CREATE TABLE "reference"."global_list" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"requires_group" boolean DEFAULT false NOT NULL,
	CONSTRAINT "global_list_tenant_id_uk" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "reference"."global_value" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"list_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"sequence" integer DEFAULT 0 NOT NULL,
	"remarks" text,
	"group_code" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "global_value_group_chk" CHECK ("reference"."global_value"."group_code" is null or "reference"."global_value"."group_code" ~ '^[A-Z]$')
);
--> statement-breakpoint
CREATE TABLE "reference"."place" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"country_code" text NOT NULL,
	"level" text NOT NULL,
	"parent_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "place_tenant_id_uk" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "reference"."place_level" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"country_code" text NOT NULL,
	"key" text NOT NULL,
	"depth" integer NOT NULL,
	"name" text NOT NULL,
	"place_type" text,
	CONSTRAINT "place_level_tenant_country_key_uk" UNIQUE("tenant_id","country_code","key"),
	CONSTRAINT "place_level_tenant_country_depth_uk" UNIQUE("tenant_id","country_code","depth"),
	CONSTRAINT "place_level_depth_chk" CHECK ("reference"."place_level"."depth" >= 0)
);
--> statement-breakpoint
CREATE TABLE "reference"."unit_conversion" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"item_id" uuid NOT NULL,
	"from_unit_id" uuid NOT NULL,
	"to_unit_id" uuid NOT NULL,
	"factor" numeric(20, 6) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "unit_conversion_distinct_chk" CHECK ("reference"."unit_conversion"."from_unit_id" <> "reference"."unit_conversion"."to_unit_id"),
	CONSTRAINT "unit_conversion_factor_chk" CHECK ("reference"."unit_conversion"."factor" > 0)
);
--> statement-breakpoint
CREATE TABLE "reference"."unit_of_measure" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"standard_code" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "unit_of_measure_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "unit_of_measure_code_len_chk" CHECK (char_length("reference"."unit_of_measure"."code") between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "reference"."global_value" ADD CONSTRAINT "global_value_list_fk" FOREIGN KEY ("tenant_id","list_id") REFERENCES "reference"."global_list"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reference"."place" ADD CONSTRAINT "place_parent_fk" FOREIGN KEY ("tenant_id","parent_id") REFERENCES "reference"."place"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reference"."place" ADD CONSTRAINT "place_level_fk" FOREIGN KEY ("tenant_id","country_code","level") REFERENCES "reference"."place_level"("tenant_id","country_code","key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reference"."unit_conversion" ADD CONSTRAINT "unit_conversion_from_fk" FOREIGN KEY ("tenant_id","from_unit_id") REFERENCES "reference"."unit_of_measure"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reference"."unit_conversion" ADD CONSTRAINT "unit_conversion_to_fk" FOREIGN KEY ("tenant_id","to_unit_id") REFERENCES "reference"."unit_of_measure"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "global_list_tenant_code_lower_uidx" ON "reference"."global_list" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "global_value_list_code_lower_uidx" ON "reference"."global_value" USING btree ("tenant_id","list_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "global_value_list_group_uidx" ON "reference"."global_value" USING btree ("tenant_id","list_id","group_code") WHERE "reference"."global_value"."group_code" is not null;--> statement-breakpoint
CREATE INDEX "global_value_list_order_idx" ON "reference"."global_value" USING btree ("tenant_id","list_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "place_tenant_parent_code_lower_uidx" ON "reference"."place" USING btree ("tenant_id",coalesce("parent_id", '00000000-0000-0000-0000-000000000000'::uuid),lower("code"));--> statement-breakpoint
CREATE INDEX "place_tenant_parent_name_idx" ON "reference"."place" USING btree ("tenant_id","parent_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_conversion_pair_uidx" ON "reference"."unit_conversion" USING btree ("tenant_id","item_id",least("from_unit_id", "to_unit_id"),greatest("from_unit_id", "to_unit_id"));--> statement-breakpoint
CREATE INDEX "unit_conversion_tenant_item_idx" ON "reference"."unit_conversion" USING btree ("tenant_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_of_measure_tenant_code_lower_uidx" ON "reference"."unit_of_measure" USING btree ("tenant_id",lower("code"));
--> statement-breakpoint
alter table "reference"."global_list" enable row level security;
--> statement-breakpoint
alter table "reference"."global_list" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."global_list"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "reference"."global_value" enable row level security;
--> statement-breakpoint
alter table "reference"."global_value" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."global_value"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "reference"."place_level" enable row level security;
--> statement-breakpoint
alter table "reference"."place_level" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."place_level"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "reference"."place" enable row level security;
--> statement-breakpoint
alter table "reference"."place" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."place"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "reference"."unit_of_measure" enable row level security;
--> statement-breakpoint
alter table "reference"."unit_of_measure" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."unit_of_measure"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "reference"."unit_conversion" enable row level security;
--> statement-breakpoint
alter table "reference"."unit_conversion" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "reference"."unit_conversion"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
