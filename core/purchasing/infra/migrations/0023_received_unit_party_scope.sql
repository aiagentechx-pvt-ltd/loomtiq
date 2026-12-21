-- ADR-0031 D4: restrictive party_scope policies for the received-unit tables, all closed to a supplier.
-- The statements are the output of partyScopeSql(scope) for each of these scopes in partyScopes
-- (infra/party-scope.ts), written by infra/party-scope.sql-escape.ts.
create policy "party_scope_select" on "purchasing"."goods_receipt_pallet"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_pallet"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_pallet"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_pallet"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_received_unit"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_received_unit"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_received_unit"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_received_unit"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_received_unit_attribute"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_received_unit_attribute"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_received_unit_attribute"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_received_unit_attribute"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_pallet_closure"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_pallet_closure"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_pallet_closure"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_pallet_closure"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);