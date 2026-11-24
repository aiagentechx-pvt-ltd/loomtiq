-- Permission keys move to the BRD actions. `manage` becomes `save` and `edit`,
-- and `move` becomes `edit`. Forward only, and safe to run again: a key that already
-- exists is left alone, and once the old keys are gone there is nothing left to copy.
--
-- The runner applies this as the schema owner, and the table forces row-level security. With no
-- tenant set, the policy would hide every row and the statements would change nothing. So the
-- force is lifted for this transaction only. ALTER TABLE holds an exclusive lock until commit, so
-- no other session sees the table unforced, and the last statement puts the force back.
ALTER TABLE "access"."role_permission" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO "access"."role_permission"
  ("id", "tenant_id", "created_by", "created_at", "updated_by", "updated_at", "version", "role_id", "permission_key")
SELECT
  gen_random_uuid(), p."tenant_id", p."created_by", now(), p."updated_by", now(), 1, p."role_id",
  regexp_replace(p."permission_key", '\.manage$', '.' || a."action")
FROM "access"."role_permission" p
CROSS JOIN (VALUES ('save'), ('edit')) AS a("action")
WHERE p."permission_key" ~ '\.manage$'
ON CONFLICT ("tenant_id", "role_id", "permission_key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "access"."role_permission"
  ("id", "tenant_id", "created_by", "created_at", "updated_by", "updated_at", "version", "role_id", "permission_key")
SELECT
  gen_random_uuid(), p."tenant_id", p."created_by", now(), p."updated_by", now(), 1, p."role_id",
  regexp_replace(p."permission_key", '\.move$', '.edit')
FROM "access"."role_permission" p
WHERE p."permission_key" ~ '\.move$'
ON CONFLICT ("tenant_id", "role_id", "permission_key") DO NOTHING;
--> statement-breakpoint
DELETE FROM "access"."role_permission" WHERE "permission_key" ~ '\.(manage|move)$';
--> statement-breakpoint
ALTER TABLE "access"."role_permission" FORCE ROW LEVEL SECURITY;
