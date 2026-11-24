-- Adds a nullable IANA time zone. This migration does not assign a zone.
create function org.is_iana_time_zone(zone text)
returns boolean
language sql
stable
as $$
  select
    zone is not null
    and zone ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+$'
    and zone !~ '^(Etc|posix|right)/'
    and exists (select 1 from pg_timezone_names where name = zone)
$$;
--> statement-breakpoint
ALTER TABLE "org"."branch" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "org"."branch" ADD CONSTRAINT "branch_time_zone_iana_chk" CHECK ("org"."branch"."time_zone" is null or org.is_iana_time_zone("org"."branch"."time_zone"));
