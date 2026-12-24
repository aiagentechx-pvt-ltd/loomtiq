-- Append-only guard for the outbox. Reuses the ledger's reject function (0010).
create trigger "outbox_event_append_only"
before update or delete on "inventory"."outbox_event"
for each row
execute function "inventory"."reject_ledger_mutation"();
--> statement-breakpoint
create trigger "outbox_event_append_only_truncate"
before truncate on "inventory"."outbox_event"
for each statement
execute function "inventory"."reject_ledger_mutation"();
