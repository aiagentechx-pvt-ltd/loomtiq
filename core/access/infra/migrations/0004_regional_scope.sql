ALTER TABLE "access"."app_user" DROP CONSTRAINT "app_user_active_scope";--> statement-breakpoint
ALTER TABLE "access"."scope_assignment" DROP CONSTRAINT "scope_assignment_level";--> statement-breakpoint
ALTER TABLE "access"."scope_assignment" ADD COLUMN "unit_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "scope_assignment_unit_uidx" ON "access"."scope_assignment" USING btree ("tenant_id","user_id","unit_id") WHERE "access"."scope_assignment"."level" = 'unit';--> statement-breakpoint
ALTER TABLE "access"."app_user" ADD CONSTRAINT "app_user_active_scope" CHECK ((
        ("access"."app_user"."active_level" is null and "access"."app_user"."active_branch_id" is null and "access"."app_user"."active_company_id" is null)
        or ("access"."app_user"."active_level" = 'branch' and "access"."app_user"."active_branch_id" is not null and "access"."app_user"."active_company_id" is null)
        or ("access"."app_user"."active_level" = 'company' and "access"."app_user"."active_company_id" is not null)
        or ("access"."app_user"."active_level" = 'unit' and "access"."app_user"."active_company_id" is null)
        or ("access"."app_user"."active_level" = 'corporate' and "access"."app_user"."active_company_id" is null)
      ));--> statement-breakpoint
ALTER TABLE "access"."scope_assignment" ADD CONSTRAINT "scope_assignment_level" CHECK ((
        ("access"."scope_assignment"."level" = 'branch' and "access"."scope_assignment"."branch_id" is not null and "access"."scope_assignment"."company_id" is null and "access"."scope_assignment"."unit_id" is null)
        or ("access"."scope_assignment"."level" = 'company' and "access"."scope_assignment"."company_id" is not null and "access"."scope_assignment"."branch_id" is null and "access"."scope_assignment"."unit_id" is null)
        or ("access"."scope_assignment"."level" = 'unit' and "access"."scope_assignment"."unit_id" is not null and "access"."scope_assignment"."branch_id" is null and "access"."scope_assignment"."company_id" is null)
        or ("access"."scope_assignment"."level" = 'corporate' and "access"."scope_assignment"."branch_id" is null and "access"."scope_assignment"."company_id" is null and "access"."scope_assignment"."unit_id" is null)
      ));