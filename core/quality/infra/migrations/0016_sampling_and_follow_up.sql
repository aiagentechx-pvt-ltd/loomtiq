CREATE TABLE "quality"."inspection_sample_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"inspection_id" uuid NOT NULL,
	"inspection_unit_id" uuid NOT NULL,
	"entry" text NOT NULL,
	"origin" text,
	"lot_code" text,
	"reason_code" text,
	"removed_by_name" text,
	CONSTRAINT "inspection_sample_unit_entry_uk" UNIQUE("tenant_id","inspection_unit_id","entry"),
	CONSTRAINT "inspection_sample_unit_entry_chk" CHECK ("quality"."inspection_sample_unit"."entry" in ('joined', 'taken_out')),
	CONSTRAINT "inspection_sample_unit_origin_chk" CHECK ("quality"."inspection_sample_unit"."origin" in ('plan', 'flag', 'failed_unit', 'inspector')),
	CONSTRAINT "inspection_sample_unit_joined_chk" CHECK (("quality"."inspection_sample_unit"."entry" = 'joined') = ("quality"."inspection_sample_unit"."origin" is not null)),
	CONSTRAINT "inspection_sample_unit_taken_out_chk" CHECK (("quality"."inspection_sample_unit"."entry" = 'taken_out') = ("quality"."inspection_sample_unit"."reason_code" is not null) and ("quality"."inspection_sample_unit"."entry" = 'taken_out') = ("quality"."inspection_sample_unit"."removed_by_name" is not null))
);
--> statement-breakpoint
ALTER TABLE "quality"."disposition" DROP CONSTRAINT "disposition_action_chk";--> statement-breakpoint
ALTER TABLE "quality"."disposition_line" DROP CONSTRAINT "disposition_line_action_chk";--> statement-breakpoint
DROP INDEX "quality"."inspection_request_source_line_uidx";--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD COLUMN "further_units" integer;--> statement-breakpoint
ALTER TABLE "quality"."inspection" ADD COLUMN "sampling_snapshot" text;--> statement-breakpoint
ALTER TABLE "quality"."inspection_unit" ADD COLUMN "pieces_checked" integer;--> statement-breakpoint
-- Moved up by hand: the foreign key below rests on this key.
ALTER TABLE "quality"."inspection_unit" ADD CONSTRAINT "inspection_unit_tenant_branch_inspection_id_uk" UNIQUE("tenant_id","branch_id","inspection_id","id");--> statement-breakpoint
ALTER TABLE "quality"."inspection_sample_unit" ADD CONSTRAINT "inspection_sample_unit_unit_fk" FOREIGN KEY ("tenant_id","branch_id","inspection_id","inspection_unit_id") REFERENCES "quality"."inspection_unit"("tenant_id","branch_id","inspection_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inspection_sample_unit_inspection_idx" ON "quality"."inspection_sample_unit" USING btree ("tenant_id","inspection_id");--> statement-breakpoint
CREATE INDEX "inspection_request_source_idx" ON "quality"."inspection_request" USING btree ("tenant_id","source_module","source_type","source_id") WHERE "quality"."inspection_request"."source_line_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "inspection_request_source_line_uidx" ON "quality"."inspection_request" USING btree ("tenant_id","source_module","source_type","source_id","source_line_id") WHERE "quality"."inspection_request"."source_line_id" is not null and "quality"."inspection_request"."previous_request_id" is null;--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_further_units_chk" CHECK (("quality"."disposition"."action" = 'inspect_more') = ("quality"."disposition"."further_units" is not null));--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_further_units_count_chk" CHECK ("quality"."disposition"."further_units" >= 1);--> statement-breakpoint
ALTER TABLE "quality"."disposition" ADD CONSTRAINT "disposition_action_chk" CHECK ("quality"."disposition"."action" in ('release', 'reject', 'adjust', 'partial_release', 'inspect_more'));--> statement-breakpoint
ALTER TABLE "quality"."inspection_unit" ADD CONSTRAINT "inspection_unit_pieces_checked_chk" CHECK ("quality"."inspection_unit"."pieces_checked" >= 1);--> statement-breakpoint
ALTER TABLE "quality"."disposition_line" ADD CONSTRAINT "disposition_line_action_chk" CHECK ("quality"."disposition_line"."action" in ('release', 'reject', 'adjust', 'inspect_more'));