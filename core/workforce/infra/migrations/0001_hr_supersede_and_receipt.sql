DROP INDEX "workforce"."separation_tenant_employee_uidx";--> statement-breakpoint
ALTER TABLE "workforce"."external_event_receipt" ADD COLUMN "outcome" text DEFAULT 'applied' NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce"."external_event_receipt" ADD COLUMN "failure" text;--> statement-breakpoint
ALTER TABLE "workforce"."separation" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "separation_tenant_employee_current_uidx" ON "workforce"."separation" USING btree ("tenant_id","employee_id") WHERE "workforce"."separation"."superseded_at" is null;--> statement-breakpoint
CREATE INDEX "separation_tenant_employee_idx" ON "workforce"."separation" USING btree ("tenant_id","employee_id");--> statement-breakpoint
ALTER TABLE "workforce"."external_event_receipt" ADD CONSTRAINT "external_event_receipt_outcome_chk" CHECK ("workforce"."external_event_receipt"."outcome" in ('applied', 'failed'));--> statement-breakpoint
ALTER TABLE "workforce"."external_event_receipt" ADD CONSTRAINT "external_event_receipt_failure_chk" CHECK (("workforce"."external_event_receipt"."outcome" = 'failed') = ("workforce"."external_event_receipt"."failure" is not null));--> statement-breakpoint
ALTER TABLE "workforce"."separation" ADD CONSTRAINT "separation_superseded_chk" CHECK ("workforce"."separation"."superseded_at" is null or "workforce"."separation"."state" = 'approved');
--> statement-breakpoint
-- A rehire supersedes the approved separation, once. An approved separation's
-- settlement only goes from pending to settled, and a settled one is final.
create or replace function "workforce"."guard_separation_update"()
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
  if old.superseded_at is not null and new.superseded_at is distinct from old.superseded_at then
    raise exception 'a separation is superseded once' using errcode = '55000';
  end if;
  if old.state = 'approved'
    and new.fnf_status is distinct from old.fnf_status
    and not (old.fnf_status = 'pending' and new.fnf_status = 'settled') then
    raise exception 'an approved separation settlement only moves from pending to settled' using errcode = '55000';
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
create or replace function "workforce"."guard_access_request_update"()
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
  if old.state <> 'open' and (
    new.state is distinct from old.state
    or new.closed_by is distinct from old.closed_by
    or new.closed_at is distinct from old.closed_at
  ) then
    raise exception 'a closed access request does not change' using errcode = '55000';
  end if;
  return new;
end;
$$;
--> statement-breakpoint
-- A receipt is written first and learns its employee once. Nothing else changes.
create or replace function "workforce"."guard_receipt_update"()
returns trigger
language plpgsql
as $$
begin
  if new.id is distinct from old.id
    or new.tenant_id is distinct from old.tenant_id
    or new.source is distinct from old.source
    or new.event_id is distinct from old.event_id
    or new.kind is distinct from old.kind
    or new.outcome is distinct from old.outcome
    or new.failure is distinct from old.failure
    or (old.employee_id is not null and new.employee_id is distinct from old.employee_id) then
    raise exception 'an external event receipt never changes' using errcode = '55000';
  end if;
  return new;
end;
$$;
