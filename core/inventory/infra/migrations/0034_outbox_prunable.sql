-- The cleanup deletes old outbox events that no consumer needs any more (#1337). A stored event still
-- never changes, and the truncate guard of 0033 stays.
drop trigger "outbox_event_append_only" on "inventory"."outbox_event";
--> statement-breakpoint
create trigger "outbox_event_no_update"
before update on "inventory"."outbox_event"
for each row
execute function "inventory"."reject_ledger_mutation"();
