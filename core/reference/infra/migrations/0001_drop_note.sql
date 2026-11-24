revoke all privileges on table "reference"."note" from "loomtiq_app";
--> statement-breakpoint
drop policy "tenant_isolation" on "reference"."note";
--> statement-breakpoint
drop index "reference"."note_tenant_code_uidx";
--> statement-breakpoint
DROP TABLE "reference"."note";
