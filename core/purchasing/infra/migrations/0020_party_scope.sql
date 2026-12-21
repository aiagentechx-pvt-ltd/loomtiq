-- ADR-0031 D4: restrictive party_scope policies, one per command, on every purchasing table.
-- The statements are the output of partyScopeSql(scope) for each scope in partyScopes
-- (infra/party-scope.ts), written by infra/party-scope.sql-escape.ts. They call
-- access.session_party_id() only, as an InitPlan: (select access.session_party_id()).
create policy "party_scope_select" on "purchasing"."purchase_order"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."purchase_order"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."purchase_order"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."purchase_order"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."purchase_order_line"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."purchase_order" as parent_row where parent_row."id" = "purchase_order_line"."purchase_order_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."purchase_order_line"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."purchase_order_line"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."purchase_order" as parent_row where parent_row."id" = "purchase_order_line"."purchase_order_id"))
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."purchase_order_line"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."expected_receipt"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()))
  with check ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."expected_receipt_line"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt_line"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt_line"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line"."expected_receipt_id"))
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt_line"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_line"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."expected_receipt_unit"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_unit"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt_unit"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_unit"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt_unit"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_unit"."expected_receipt_id"))
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_unit"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt_unit"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "expected_receipt_unit"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."expected_receipt_unit_attribute"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt_unit" as parent_row where parent_row."id" = "expected_receipt_unit_attribute"."expected_receipt_unit_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."expected_receipt_unit_attribute"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt_unit" as parent_row where parent_row."id" = "expected_receipt_unit_attribute"."expected_receipt_unit_id"));
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."expected_receipt_unit_attribute"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt_unit" as parent_row where parent_row."id" = "expected_receipt_unit_attribute"."expected_receipt_unit_id"))
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt_unit" as parent_row where parent_row."id" = "expected_receipt_unit_attribute"."expected_receipt_unit_id"));
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."expected_receipt_unit_attribute"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt_unit" as parent_row where parent_row."id" = "expected_receipt_unit_attribute"."expected_receipt_unit_id"));
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."gate_pass"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "gate_pass"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."gate_pass"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "gate_pass"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."gate_pass"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "gate_pass"."expected_receipt_id"))
  with check ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "gate_pass"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."gate_pass"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."expected_receipt" as parent_row where parent_row."id" = "gate_pass"."expected_receipt_id"));
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or "supplier_id" = (select access.session_party_id()));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_line"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null or exists (select 1 from "purchasing"."goods_receipt" as parent_row where parent_row."id" = "goods_receipt_line"."goods_receipt_id"));
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_line"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_line"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_line"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_discrepancy"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_discrepancy"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_discrepancy"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_discrepancy"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_discrepancy_photo"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_discrepancy_photo"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_discrepancy_photo"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_discrepancy_photo"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_unloading_event"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_unloading_event"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_unloading_event"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_unloading_event"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."supplier_waiting_terms"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."supplier_waiting_terms"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."supplier_waiting_terms"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."supplier_waiting_terms"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_waiting_charge"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_waiting_charge"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_waiting_charge"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_waiting_charge"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_select" on "purchasing"."goods_receipt_package_weight"
  as restrictive
  for select
  to public
  using ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_insert" on "purchasing"."goods_receipt_package_weight"
  as restrictive
  for insert
  to public
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_update" on "purchasing"."goods_receipt_package_weight"
  as restrictive
  for update
  to public
  using ((select access.session_party_id()) is null)
  with check ((select access.session_party_id()) is null);
--> statement-breakpoint
create policy "party_scope_delete" on "purchasing"."goods_receipt_package_weight"
  as restrictive
  for delete
  to public
  using ((select access.session_party_id()) is null);
