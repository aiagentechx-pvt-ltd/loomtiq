CREATE TABLE "finance_core"."account_group" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"name" text NOT NULL,
	"classification" text NOT NULL,
	"group_type" text NOT NULL,
	"parent_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "account_group_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "account_group_number_chk" CHECK ("finance_core"."account_group"."number" ~ '^[1-4][0-9]{6}$'),
	CONSTRAINT "account_group_classification_chk" CHECK ("finance_core"."account_group"."classification" in ('1', '2', '3', '4')),
	CONSTRAINT "account_group_type_chk" CHECK (("finance_core"."account_group"."group_type", "finance_core"."account_group"."classification") in (('DI', '1'), ('II', '1'), ('DE', '2'), ('IE', '2'), ('LG', '3'), ('AG', '4'))),
	CONSTRAINT "account_group_name_chk" CHECK (char_length(btrim("finance_core"."account_group"."name")) between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "finance_core"."ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"group_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "ledger_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "ledger_kind_chk" CHECK ("finance_core"."ledger"."kind" in ('general', 'control')),
	CONSTRAINT "ledger_code_chk" CHECK (("finance_core"."ledger"."kind" = 'general' and "finance_core"."ledger"."code" ~ '^[1-4][0-9]{9}$') or ("finance_core"."ledger"."kind" = 'control' and "finance_core"."ledger"."code" ~ '^[1-4][0-9]{8}$')),
	CONSTRAINT "ledger_name_chk" CHECK (char_length(btrim("finance_core"."ledger"."name")) between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "finance_core"."party" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"company_id" uuid NOT NULL,
	"party_type" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"control_account_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "party_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "party_type_chk" CHECK ("finance_core"."party"."party_type" in ('creditor', 'debtor', 'associate')),
	CONSTRAINT "party_code_chk" CHECK (("finance_core"."party"."party_type" = 'creditor' and "finance_core"."party"."code" ~ '^C[0-9]{6}$') or ("finance_core"."party"."party_type" = 'debtor' and "finance_core"."party"."code" ~ '^D[0-9]{6}$') or ("finance_core"."party"."party_type" = 'associate' and "finance_core"."party"."code" ~ '^A[0-9]{6}$')),
	CONSTRAINT "party_name_chk" CHECK (char_length(btrim("finance_core"."party"."name")) between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "finance_core"."account_group" ADD CONSTRAINT "account_group_parent_fk" FOREIGN KEY ("tenant_id","parent_id") REFERENCES "finance_core"."account_group"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_core"."ledger" ADD CONSTRAINT "ledger_group_fk" FOREIGN KEY ("tenant_id","group_id") REFERENCES "finance_core"."account_group"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_core"."party" ADD CONSTRAINT "party_control_account_fk" FOREIGN KEY ("tenant_id","control_account_id") REFERENCES "finance_core"."ledger"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_group_company_number_uidx" ON "finance_core"."account_group" USING btree ("tenant_id","company_id","number");--> statement-breakpoint
CREATE INDEX "account_group_company_parent_idx" ON "finance_core"."account_group" USING btree ("tenant_id","company_id","parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_company_code_uidx" ON "finance_core"."ledger" USING btree ("tenant_id","company_id","code");--> statement-breakpoint
CREATE INDEX "ledger_company_group_idx" ON "finance_core"."ledger" USING btree ("tenant_id","company_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "party_company_code_uidx" ON "finance_core"."party" USING btree ("tenant_id","company_id","code");--> statement-breakpoint
CREATE INDEX "party_company_control_idx" ON "finance_core"."party" USING btree ("tenant_id","company_id","control_account_id");
--> statement-breakpoint
-- Company-owned rows. The policy statements are the output of
-- rowLevelSecuritySql({ ownership: 'company' }) from platform/tenancy.
alter table "finance_core"."account_group" enable row level security;
--> statement-breakpoint
alter table "finance_core"."account_group" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "finance_core"."account_group"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "finance_core"."ledger" enable row level security;
--> statement-breakpoint
alter table "finance_core"."ledger" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "finance_core"."ledger"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])));
--> statement-breakpoint
alter table "finance_core"."party" enable row level security;
--> statement-breakpoint
alter table "finance_core"."party" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "finance_core"."party"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid and company_id = any (coalesce(string_to_array(nullif(current_setting('app.company_ids', true), ''), ',')::uuid[], array[]::uuid[])));
