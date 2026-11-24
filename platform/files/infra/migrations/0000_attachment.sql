CREATE TABLE "files"."attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"rejection_reason" text,
	"record_module" text,
	"record_entity" text,
	"record_id" uuid,
	CONSTRAINT "attachment_status" CHECK ("files"."attachment"."status" in ('pending', 'available', 'rejected')),
	CONSTRAINT "attachment_size_positive" CHECK ("files"."attachment"."size_bytes" > 0),
	CONSTRAINT "attachment_name_not_blank" CHECK (char_length(btrim("files"."attachment"."name")) > 0),
	CONSTRAINT "attachment_key_in_tenant" CHECK (left("files"."attachment"."storage_key", 37) = "files"."attachment"."tenant_id"::text || '/'),
	CONSTRAINT "attachment_record_whole" CHECK (("files"."attachment"."record_module" is null and "files"."attachment"."record_entity" is null and "files"."attachment"."record_id" is null)
        or ("files"."attachment"."record_module" is not null and "files"."attachment"."record_entity" is not null and "files"."attachment"."record_id" is not null)),
	CONSTRAINT "attachment_record_needs_available" CHECK ("files"."attachment"."record_id" is null or "files"."attachment"."status" = 'available')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "attachment_tenant_storage_key_uidx" ON "files"."attachment" USING btree ("tenant_id","storage_key");--> statement-breakpoint
CREATE INDEX "attachment_record_idx" ON "files"."attachment" USING btree ("tenant_id","record_module","record_entity","record_id");--> statement-breakpoint
CREATE INDEX "attachment_uploader_idx" ON "files"."attachment" USING btree ("tenant_id","created_by");
--> statement-breakpoint
-- The statements below are the output of rowLevelSecuritySql({ ownership: 'tenant' }) from platform/tenancy.
alter table "files"."attachment" enable row level security;
--> statement-breakpoint
alter table "files"."attachment" force row level security;
--> statement-breakpoint
create policy "tenant_isolation" on "files"."attachment"
  as permissive
  for all
  to public
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
