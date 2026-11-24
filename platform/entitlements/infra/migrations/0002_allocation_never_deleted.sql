-- The ledger keeps every unit ever taken. A release sets released_at; a row is never deleted.
create function "entitlement"."reject_delete"()
returns trigger
language plpgsql
as $$
begin
  raise exception 'entitlement allocations are never deleted' using errcode = '55000';
end;
$$;
--> statement-breakpoint
create trigger "allocation_no_delete" before delete on "entitlement"."allocation"
for each row execute function "entitlement"."reject_delete"();
