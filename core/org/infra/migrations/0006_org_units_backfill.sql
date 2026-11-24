-- Existing companies and branches become units that keep their ids, so every
-- reference to org.company and org.branch stays valid. Unused levels get one hidden
-- default unit per parent (ADR-0006), so every branch has a complete path.
-- This only adds rows. It is safe to run again: each statement skips what exists.
--
-- The runner applies this migration as org_owner, which may not be a superuser. Row-level
-- security is forced on the owner and no tenant is set here, so the copy would see no rows
-- and still succeed. The owner lifts FORCE on the four tables for this transaction, copies,
-- and forces it again. The last statement fails the migration if the copy came up short.
alter table "org"."company" no force row level security;
--> statement-breakpoint
alter table "org"."branch" no force row level security;
--> statement-breakpoint
alter table "org"."unit" no force row level security;
--> statement-breakpoint
alter table "org"."unit_link" no force row level security;
--> statement-breakpoint
insert into "org"."unit" ("id", "tenant_id", "created_by", "updated_by", "level", "hidden", "active_from", "inactive_from")
select c."id", c."tenant_id", c."created_by", c."updated_by", 'company', false,
  (c."created_at" at time zone 'UTC')::date,
  case when c."active" then null else (c."updated_at" at time zone 'UTC')::date end
from "org"."company" c
on conflict ("id") do nothing;
--> statement-breakpoint
-- One hidden default child per parent for each unused level, from company down to zone.
-- gen_random_uuid() is a version 4 id. Rows the application creates use version 7.
do $$
declare
  pair text[];
  pairs text[] := array['company,division', 'division,region_zone', 'region_zone,region', 'region,zone'];
  entry text;
begin
  foreach entry in array pairs loop
    pair := string_to_array(entry, ',');
    execute format($sql$
      with parents as (
        select p."id", p."tenant_id", p."created_by", p."updated_by", p."active_from"
        from "org"."unit" p
        where p."level" = %1$L
          and not exists (
            select 1 from "org"."unit" k where k."default_for" = p."id"
          )
      ),
      made as (
        select gen_random_uuid() as "child_id", parents.*
        from parents
      ),
      added as (
        insert into "org"."unit" ("id", "tenant_id", "created_by", "updated_by", "level", "hidden", "active_from", "default_for")
        select m."child_id", m."tenant_id", m."created_by", m."updated_by", %2$L, true, m."active_from", m."id"
        from made m
        returning "id"
      )
      insert into "org"."unit_link" ("id", "tenant_id", "created_by", "updated_by", "child_id", "child_level", "parent_id", "parent_level", "valid_from")
      select gen_random_uuid(), m."tenant_id", m."created_by", m."updated_by", m."child_id", %2$L, m."id", %1$L, m."active_from"
      from made m
    $sql$, pair[1], pair[2]);
  end loop;
end
$$;
--> statement-breakpoint
insert into "org"."unit" ("id", "tenant_id", "created_by", "updated_by", "level", "hidden", "active_from", "inactive_from")
select b."id", b."tenant_id", b."created_by", b."updated_by", 'branch', false,
  (b."created_at" at time zone 'UTC')::date,
  case when b."active" then null else (b."updated_at" at time zone 'UTC')::date end
from "org"."branch" b
on conflict ("id") do nothing;
--> statement-breakpoint
insert into "org"."unit_link" ("id", "tenant_id", "created_by", "updated_by", "child_id", "child_level", "parent_id", "parent_level", "valid_from")
select gen_random_uuid(), b."tenant_id", b."created_by", b."updated_by", b."id", 'branch', z."id", 'zone',
  greatest(bu."active_from", l4."valid_from")
from "org"."branch" b
join "org"."unit" bu on bu."id" = b."id"
join "org"."unit" d on d."default_for" = b."company_id"
join "org"."unit" rz on rz."default_for" = d."id"
join "org"."unit" r on r."default_for" = rz."id"
join "org"."unit" z on z."default_for" = r."id"
join "org"."unit_link" l4 on l4."child_id" = z."id"
where not exists (select 1 from "org"."unit_link" x where x."child_id" = b."id");
--> statement-breakpoint
do $$
declare
  companies bigint;
  branches bigint;
  units bigint;
  missing bigint;
begin
  select count(*) into companies from "org"."company";
  select count(*) into branches from "org"."branch";
  select count(*) into units from "org"."unit" where "level" in ('company', 'branch') or "hidden";
  -- Four hidden units per company, plus the companies and branches themselves.
  if units <> companies + branches + 4 * companies then
    raise exception 'org unit backfill copied % units, expected %', units, companies + branches + 4 * companies;
  end if;
  select count(*) into missing from "org"."branch" b
  where not exists (select 1 from "org"."unit_link" l where l."child_id" = b."id");
  if missing <> 0 then
    raise exception 'org unit backfill left % branches without a parent', missing;
  end if;
end
$$;
--> statement-breakpoint
alter table "org"."company" force row level security;
--> statement-breakpoint
alter table "org"."branch" force row level security;
--> statement-breakpoint
alter table "org"."unit" force row level security;
--> statement-breakpoint
alter table "org"."unit_link" force row level security;
