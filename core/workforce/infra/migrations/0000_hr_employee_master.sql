CREATE TABLE "workforce"."access_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"employee_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	CONSTRAINT "access_request_state_chk" CHECK ("workforce"."access_request"."state" in ('open', 'fulfilled', 'cancelled')),
	CONSTRAINT "access_request_closed_chk" CHECK (("workforce"."access_request"."state" = 'open') = ("workforce"."access_request"."closed_at" is null and "workforce"."access_request"."closed_by" is null))
);
--> statement-breakpoint
CREATE TABLE "workforce"."employee" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"full_name" text NOT NULL,
	"designation" text NOT NULL,
	"date_of_joining" date NOT NULL,
	"work_email" text,
	"mobile" text,
	"company_id" uuid NOT NULL,
	"home_branch_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"status_reason" text,
	"status_effective_on" date,
	"source" text DEFAULT 'loomtiq' NOT NULL,
	"external_ref" text,
	CONSTRAINT "employee_status_chk" CHECK ("workforce"."employee"."status" in ('active', 'inactive')),
	CONSTRAINT "employee_status_effective_chk" CHECK (("workforce"."employee"."status_reason" is null) = ("workforce"."employee"."status_effective_on" is null))
);
--> statement-breakpoint
CREATE TABLE "workforce"."employment_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"employee_id" uuid NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"effective_on" date NOT NULL,
	"trigger" text NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "employment_event_from_chk" CHECK ("workforce"."employment_event"."from_status" in ('active', 'inactive')),
	CONSTRAINT "employment_event_to_chk" CHECK ("workforce"."employment_event"."to_status" in ('active', 'inactive') and "workforce"."employment_event"."to_status" <> "workforce"."employment_event"."from_status"),
	CONSTRAINT "employment_event_trigger_chk" CHECK ("workforce"."employment_event"."trigger" in ('admin', 'policy_on_separation_approved', 'policy_on_fnf_settled', 'external'))
);
--> statement-breakpoint
CREATE TABLE "workforce"."external_event_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"source" text NOT NULL,
	"event_id" text NOT NULL,
	"kind" text NOT NULL,
	"employee_id" uuid
);
--> statement-breakpoint
CREATE TABLE "workforce"."separation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"employee_id" uuid NOT NULL,
	"last_working_day" date NOT NULL,
	"reason" text NOT NULL,
	"remarks" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"fnf_status" text DEFAULT 'pending' NOT NULL,
	"fnf_settled_on" date,
	"fnf_reference" text,
	CONSTRAINT "separation_reason_chk" CHECK ("workforce"."separation"."reason" in ('resigned', 'terminated', 'retired', 'absconded', 'other')),
	CONSTRAINT "separation_state_chk" CHECK ("workforce"."separation"."state" in ('draft', 'approved')),
	CONSTRAINT "separation_fnf_status_chk" CHECK ("workforce"."separation"."fnf_status" in ('not_applicable', 'pending', 'settled')),
	CONSTRAINT "separation_approval_chk" CHECK (("workforce"."separation"."state" = 'approved') = ("workforce"."separation"."approved_by" is not null and "workforce"."separation"."approved_at" is not null)),
	CONSTRAINT "separation_fnf_settled_chk" CHECK (("workforce"."separation"."fnf_status" = 'settled') = ("workforce"."separation"."fnf_settled_on" is not null and "workforce"."separation"."fnf_reference" is not null))
);
--> statement-breakpoint
-- The composite foreign keys below need this key first.
CREATE UNIQUE INDEX "employee_tenant_id_uidx" ON "workforce"."employee" USING btree ("tenant_id","id");--> statement-breakpoint
ALTER TABLE "workforce"."access_request" ADD CONSTRAINT "access_request_employee_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "workforce"."employee"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce"."employment_event" ADD CONSTRAINT "employment_event_employee_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "workforce"."employee"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce"."external_event_receipt" ADD CONSTRAINT "external_event_receipt_employee_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "workforce"."employee"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce"."separation" ADD CONSTRAINT "separation_employee_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "workforce"."employee"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_request_tenant_employee_idx" ON "workforce"."access_request" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "access_request_one_open_uidx" ON "workforce"."access_request" USING btree ("tenant_id","employee_id") WHERE "workforce"."access_request"."state" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "employee_tenant_code_lower_uidx" ON "workforce"."employee" USING btree ("tenant_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "employee_tenant_source_external_ref_uidx" ON "workforce"."employee" USING btree ("tenant_id","source","external_ref") WHERE "workforce"."employee"."external_ref" is not null;--> statement-breakpoint
CREATE INDEX "employee_tenant_home_branch_idx" ON "workforce"."employee" USING btree ("tenant_id","home_branch_id");--> statement-breakpoint
CREATE INDEX "employee_tenant_company_idx" ON "workforce"."employee" USING btree ("tenant_id","company_id");--> statement-breakpoint
CREATE INDEX "employee_tenant_status_idx" ON "workforce"."employee" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "employment_event_tenant_employee_idx" ON "workforce"."employment_event" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE INDEX "employment_event_unprocessed_idx" ON "workforce"."employment_event" USING btree ("tenant_id","created_at") WHERE "workforce"."employment_event"."processed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "external_event_receipt_tenant_source_event_uidx" ON "workforce"."external_event_receipt" USING btree ("tenant_id","source","event_id");--> statement-breakpoint
CREATE INDEX "external_event_receipt_employee_idx" ON "workforce"."external_event_receipt" USING btree ("tenant_id","employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "separation_tenant_employee_uidx" ON "workforce"."separation" USING btree ("tenant_id","employee_id");
--> statement-breakpoint
-- company_id and home_branch_id name org.company and org.branch (ADR-0004,
-- decision 4). They are checked ids: a module's migration role has no
-- REFERENCES privilege on another module's schema. The write path reads both
-- through the org module before it stores them.
comment on column "workforce"."employee"."company_id" is 'Owner: org.company.id. Checked by the write path, not a foreign key.';
--> statement-breakpoint
comment on column "workforce"."employee"."home_branch_id" is 'Owner: org.branch.id. Checked by the write path, not a foreign key.';
--> statement-breakpoint
-- Masters and records are never deleted (rule 7).
create function "workforce"."reject_delete"()
returns trigger
language plpgsql
as $$
begin
  raise exception 'workforce rows are never deleted' using errcode = '55000';
end;
$$;
--> statement-breakpoint
create trigger "employee_no_delete" before delete on "workforce"."employee"
for each row execute function "workforce"."reject_delete"();
--> statement-breakpoint
create trigger "separation_no_delete" before delete on "workforce"."separation"
for each row execute function "workforce"."reject_delete"();
--> statement-breakpoint
create trigger "employment_event_no_delete" before delete on "workforce"."employment_event"
for each row execute function "workforce"."reject_delete"();
--> statement-breakpoint
create trigger "access_request_no_delete" before delete on "workforce"."access_request"
for each row execute function "workforce"."reject_delete"();
--> statement-breakpoint
create trigger "external_event_receipt_no_delete" before delete on "workforce"."external_event_receipt"
for each row execute function "workforce"."reject_delete"();
--> statement-breakpoint
-- The employee code is the ERP user ID. It is chosen once.
create function "workforce"."guard_employee_update"()
returns trigger
language plpgsql
as $$
begin
  if new.code is distinct from old.code
    or new.tenant_id is distinct from old.tenant_id
    or new.id is distinct from old.id then
    raise exception 'the employee code never changes' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger "employee_guard_update" before update on "workforce"."employee"
for each row execute function "workforce"."guard_employee_update"();
--> statement-breakpoint
-- An approved separation is final. Only the settlement fields move on, and a
-- settled settlement does not reopen.
create function "workforce"."guard_separation_update"()
returns trigger
language plpgsql
as $$
begin
  if new.employee_id is distinct from old.employee_id
    or new.tenant_id is distinct from old.tenant_id then
    raise exception 'a separation belongs to one employee' using errcode = '55000';
  end if;
  if old.state = 'approved' and (
    new.state is distinct from old.state
    or new.last_working_day is distinct from old.last_working_day
    or new.reason is distinct from old.reason
    or new.remarks is distinct from old.remarks
    or new.approved_by is distinct from old.approved_by
    or new.approved_at is distinct from old.approved_at
  ) then
    raise exception 'an approved separation cannot be changed' using errcode = '55000';
  end if;
  if old.fnf_status = 'settled' and (
    new.fnf_status is distinct from old.fnf_status
    or new.fnf_settled_on is distinct from old.fnf_settled_on
    or new.fnf_reference is distinct from old.fnf_reference
  ) then
    raise exception 'a settled settlement cannot be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger "separation_guard_update" before update on "workforce"."separation"
for each row execute function "workforce"."guard_separation_update"();
--> statement-breakpoint
-- The outbox is append-only. A consumer sets processed_at once. Nothing else
-- about the row changes.
create function "workforce"."guard_employment_event_update"()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
    or new.tenant_id is distinct from old.tenant_id
    or new.employee_id is distinct from old.employee_id
    or new.from_status is distinct from old.from_status
    or new.to_status is distinct from old.to_status
    or new.reason is distinct from old.reason
    or new.effective_on is distinct from old.effective_on
    or new.trigger is distinct from old.trigger
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception 'employment events are append-only' using errcode = '55000';
  end if;
  if old.processed_at is not null and new.processed_at is distinct from old.processed_at then
    raise exception 'an employment event is processed once' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger "employment_event_guard_update" before update on "workforce"."employment_event"
for each row execute function "workforce"."guard_employment_event_update"();
--> statement-breakpoint
create function "workforce"."guard_access_request_update"()
returns trigger
language plpgsql
as $$
begin
  if new.employee_id is distinct from old.employee_id
    or new.tenant_id is distinct from old.tenant_id
    or new.requested_by is distinct from old.requested_by
    or new.requested_at is distinct from old.requested_at
    or new.note is distinct from old.note then
    raise exception 'an access request keeps what was asked' using errcode = '55000';
  end if;
  if old.state <> 'open' and new.state is distinct from old.state then
    raise exception 'a closed access request does not reopen' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger "access_request_guard_update" before update on "workforce"."access_request"
for each row execute function "workforce"."guard_access_request_update"();
--> statement-breakpoint
create function "workforce"."guard_receipt_update"()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
    or new.tenant_id is distinct from old.tenant_id
    or new.source is distinct from old.source
    or new.event_id is distinct from old.event_id
    or new.kind is distinct from old.kind
    or new.employee_id is distinct from old.employee_id then
    raise exception 'an external event receipt never changes' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
create trigger "external_event_receipt_guard_update" before update on "workforce"."external_event_receipt"
for each row execute function "workforce"."guard_receipt_update"();
--> statement-breakpoint
-- The policy statements are the output of rowLevelSecuritySql({ schema: 'workforce',
-- table, ownership: 'tenant' }) from platform/tenancy. Employees are
-- tenant-owned: the home branch is a column, and visibility by branch is the
-- list query's job.
alter table "workforce"."employee" enable row level security;
--> statement-breakpoint
alter table "workforce"."employee" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "workforce"."employee"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "workforce"."separation" enable row level security;
--> statement-breakpoint
alter table "workforce"."separation" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "workforce"."separation"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "workforce"."employment_event" enable row level security;
--> statement-breakpoint
alter table "workforce"."employment_event" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "workforce"."employment_event"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "workforce"."access_request" enable row level security;
--> statement-breakpoint
alter table "workforce"."access_request" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "workforce"."access_request"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
alter table "workforce"."external_event_receipt" enable row level security;
--> statement-breakpoint
alter table "workforce"."external_event_receipt" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "workforce"."external_event_receipt"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
