-- Append-only guard for the ledger. Copied from audit's reject trigger shape.
create function "inventory"."reject_ledger_mutation"()
returns trigger
language plpgsql
as $$
begin
  raise exception 'inventory ledger rows are append-only' using errcode = '55000';
end;
$$;
--> statement-breakpoint
create trigger "movement_append_only"
before update or delete on "inventory"."movement"
for each row
execute function "inventory"."reject_ledger_mutation"();
--> statement-breakpoint
create trigger "movement_append_only_truncate"
before truncate on "inventory"."movement"
for each statement
execute function "inventory"."reject_ledger_mutation"();
--> statement-breakpoint
create trigger "movement_line_append_only"
before update or delete on "inventory"."movement_line"
for each row
execute function "inventory"."reject_ledger_mutation"();
--> statement-breakpoint
create trigger "movement_line_append_only_truncate"
before truncate on "inventory"."movement_line"
for each statement
execute function "inventory"."reject_ledger_mutation"();
--> statement-breakpoint
grant execute on function "inventory"."reject_ledger_mutation"() to "loomtiq_app";
