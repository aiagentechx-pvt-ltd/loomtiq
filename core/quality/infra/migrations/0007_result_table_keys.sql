ALTER TABLE "quality"."disposition" DROP CONSTRAINT "disposition_action_chk";--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id");--> statement-breakpoint
ALTER TABLE "quality"."inspection" ADD CONSTRAINT "inspection_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id");--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_action_chk" CHECK ("quality"."disposition"."action" in ('release', 'reject', 'partial_release'));