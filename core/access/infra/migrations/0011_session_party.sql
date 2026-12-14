-- ADR-0031 D4: the supplier a session acts for, read from the database.
-- Purchasing policies call this function and nothing else from access, so application
-- code cannot leave the supplier out of a query. It runs as the caller (security invoker),
-- so the tenant policy on access.app_user still applies, and it returns null for a staff
-- user, an unknown user id (a system caller), no app.user_id, or another tenant's user.
create function "access"."session_party_id"()
returns uuid
language sql
stable
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select u.party_id
  from "access"."app_user" u
  where u.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and u.id = nullif(current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
-- The runner grants the app role tables and sequences only, never functions.
grant execute on function "access"."session_party_id"() to "loomtiq_app";
--> statement-breakpoint
-- ADR-0031 Q19: purchasing's party_scope policies call this function, the one cross-module
-- dependency in SQL. Its migration role must be able to find it; it reads nothing else of access.
grant usage on schema "access" to "purchasing_owner";
