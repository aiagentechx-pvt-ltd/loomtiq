-- ADR-0031 D4: restrictive party_scope policies for the claims against a supplier and what a goods
-- receipt line replaces of them. A supplier session reads and writes none of them.
-- The statements are the output of partyScopeSql(scope) for each scope in partyScopes
-- (infra/party-scope.ts), written by infra/party-scope.sql-escape.ts.
create policy "party_scope_select" on "purchasing"."supplier_claim"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."supplier_claim"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."supplier_claim"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."supplier_claim"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."supplier_claim_entry"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."supplier_claim_entry"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."supplier_claim_entry"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."supplier_claim_entry"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_claim_replacement"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_claim_replacement"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_claim_replacement"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_claim_replacement"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
