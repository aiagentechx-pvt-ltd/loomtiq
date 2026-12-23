-- finance_core belonged to a module that was removed (ADR-0002, amendment of 23 Dec 2026).
-- The runner reads migrations from existing modules only, so its drop lives here, beside the
-- company calendar. The schema's own role must drop it, because the runner applies this file as
-- periods_owner. Tables are named and there is no cascade: anything else in the schema stops the
-- migration. A new database has no such schema, and nothing happens.
do $$
begin
  if exists (select from pg_namespace where nspname = 'finance_core') then
    set local role "finance_core_owner";
    drop table if exists
      "finance_core"."party",
      "finance_core"."ledger",
      "finance_core"."account_group",
      "finance_core"."schema_migration";
    drop schema "finance_core";
    set local role "periods_owner";
  end if;
end
$$;
