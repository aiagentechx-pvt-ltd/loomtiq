-- ADR-0031 D4: restrictive party_scope policies for the progress of an expected receipt line. A supplier
-- reads the rows of its own expected receipts and writes none.
-- The statements are the output of partyScopeSql(scope) for this scope in partyScopes
-- (infra/party-scope.ts), written by infra/party-scope.sql-escape.ts.
create policy "party_scope_select" on "purchasing"."expected_receipt_line_progress"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line_progress"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt_line_progress"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt_line_progress"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt_line_progress"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
