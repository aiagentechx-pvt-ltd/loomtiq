-- ADR-0031 D4: restrictive party_scope policies for the rows that close a rest, closed to a supplier.
-- The statements are the output of partyScopeSql(scope) for this scope in partyScopes
-- (infra/party-scope.ts), written by infra/party-scope.sql-escape.ts.
create policy "party_scope_select" on "purchasing"."expected_receipt_line_closure"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt_line_closure"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt_line_closure"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt_line_closure"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
