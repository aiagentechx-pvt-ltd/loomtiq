CREATE SCHEMA "labelling";
--> statement-breakpoint
CREATE TABLE "labelling"."print_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"printer_id" uuid NOT NULL,
	"copies" integer NOT NULL,
	"reprint_of_job_id" uuid,
	"reason_code" text,
	CONSTRAINT "print_job_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "print_job_kind_chk" CHECK ("labelling"."print_job"."kind" in ('unit_face', 'unit_end', 'pallet', 'bin')),
	CONSTRAINT "print_job_copies_chk" CHECK ("labelling"."print_job"."copies" between 1 and 5),
	CONSTRAINT "print_job_reprint_chk" CHECK (("labelling"."print_job"."reprint_of_job_id" is null) = ("labelling"."print_job"."reason_code" is null)),
	CONSTRAINT "print_job_reason_code_chk" CHECK ("labelling"."print_job"."reason_code" is null or "labelling"."print_job"."reason_code" ~ '^[a-z0-9_]{1,40}$')
);
--> statement-breakpoint
CREATE TABLE "labelling"."print_job_label" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"subject_kind" text NOT NULL,
	"subject_id" uuid,
	"subject_code" text NOT NULL,
	CONSTRAINT "print_job_label_subject_kind_chk" CHECK ("labelling"."print_job_label"."subject_kind" in ('handling_unit', 'declared_package', 'place', 'issued_code')),
	CONSTRAINT "print_job_label_subject_code_chk" CHECK (char_length("labelling"."print_job_label"."subject_code") >= 1)
);
--> statement-breakpoint
CREATE TABLE "labelling"."print_job_outcome" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "print_job_outcome_chk" CHECK ("labelling"."print_job_outcome"."outcome" in ('sent', 'failed', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "labelling"."printer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"dpi" integer NOT NULL,
	"label_width_mm" integer NOT NULL,
	"label_height_mm" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "printer_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "printer_name_chk" CHECK (char_length("labelling"."printer"."name") between 1 and 80),
	CONSTRAINT "printer_host_chk" CHECK ("labelling"."printer"."host" ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'),
	CONSTRAINT "printer_dpi_chk" CHECK ("labelling"."printer"."dpi" in (203, 300, 600)),
	CONSTRAINT "printer_label_width_chk" CHECK ("labelling"."printer"."label_width_mm" between 20 and 120),
	CONSTRAINT "printer_label_height_chk" CHECK ("labelling"."printer"."label_height_mm" between 10 and 200)
);
--> statement-breakpoint
ALTER TABLE "labelling"."print_job" ADD CONSTRAINT "print_job_printer_fk" FOREIGN KEY ("tenant_id","branch_id","printer_id") REFERENCES "labelling"."printer"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labelling"."print_job" ADD CONSTRAINT "print_job_reprint_of_fk" FOREIGN KEY ("tenant_id","branch_id","reprint_of_job_id") REFERENCES "labelling"."print_job"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labelling"."print_job_label" ADD CONSTRAINT "print_job_label_job_fk" FOREIGN KEY ("tenant_id","branch_id","job_id") REFERENCES "labelling"."print_job"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "labelling"."print_job_outcome" ADD CONSTRAINT "print_job_outcome_job_fk" FOREIGN KEY ("tenant_id","branch_id","job_id") REFERENCES "labelling"."print_job"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "print_job_tenant_command_uidx" ON "labelling"."print_job" USING btree ("tenant_id","command_id");--> statement-breakpoint
CREATE INDEX "print_job_tenant_branch_printer_idx" ON "labelling"."print_job" USING btree ("tenant_id","branch_id","printer_id");--> statement-breakpoint
CREATE INDEX "print_job_tenant_reprint_of_idx" ON "labelling"."print_job" USING btree ("tenant_id","reprint_of_job_id");--> statement-breakpoint
CREATE INDEX "print_job_label_job_idx" ON "labelling"."print_job_label" USING btree ("tenant_id","job_id");--> statement-breakpoint
CREATE INDEX "print_job_label_subject_idx" ON "labelling"."print_job_label" USING btree ("tenant_id","subject_kind","subject_id");--> statement-breakpoint
CREATE INDEX "print_job_outcome_job_idx" ON "labelling"."print_job_outcome" USING btree ("tenant_id","job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printer_tenant_branch_name_lower_uidx" ON "labelling"."printer" USING btree ("tenant_id","branch_id",lower("name"));