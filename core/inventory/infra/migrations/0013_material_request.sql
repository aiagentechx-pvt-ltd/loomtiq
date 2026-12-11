CREATE TABLE "inventory"."material_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"number" text NOT NULL,
	"state" text NOT NULL,
	"for_document_type" text,
	"for_document_id" uuid,
	"for_document_code" text,
	"needed_by" date NOT NULL,
	"raised_on" date NOT NULL,
	"to_location_id" uuid NOT NULL,
	"note" text,
	"cancel_reason_code" text,
	"raised_by_name" text NOT NULL,
	CONSTRAINT "material_request_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "material_request_state_chk" CHECK ("inventory"."material_request"."state" in ('open', 'closed', 'cancelled')),
	CONSTRAINT "material_request_for_document_chk" CHECK (("inventory"."material_request"."for_document_type" is null) = ("inventory"."material_request"."for_document_code" is null)),
	CONSTRAINT "material_request_cancel_reason_chk" CHECK (("inventory"."material_request"."state" = 'cancelled' and "inventory"."material_request"."cancel_reason_code" is not null) or ("inventory"."material_request"."state" <> 'cancelled' and "inventory"."material_request"."cancel_reason_code" is null)),
	CONSTRAINT "material_request_note_chk" CHECK ("inventory"."material_request"."note" is null or char_length("inventory"."material_request"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "inventory"."material_request_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"material_request_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"requested_quantity_value" numeric(20, 6) NOT NULL,
	"requested_quantity_unit" text NOT NULL,
	"requested_base" numeric(20, 6) NOT NULL,
	CONSTRAINT "material_request_line_tenant_branch_id_uk" UNIQUE("tenant_id","branch_id","id"),
	CONSTRAINT "material_request_line_number_uk" UNIQUE("tenant_id","branch_id","material_request_id","line_no"),
	CONSTRAINT "material_request_line_number_chk" CHECK ("inventory"."material_request_line"."line_no" >= 1),
	CONSTRAINT "material_request_line_quantity_value_chk" CHECK ("inventory"."material_request_line"."requested_quantity_value" > 0),
	CONSTRAINT "material_request_line_requested_base_chk" CHECK ("inventory"."material_request_line"."requested_base" > 0)
);
--> statement-breakpoint
ALTER TABLE "inventory"."material_request" ADD CONSTRAINT "material_request_to_location_fk" FOREIGN KEY ("tenant_id","branch_id","to_location_id") REFERENCES "inventory"."location"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."material_request_line" ADD CONSTRAINT "material_request_line_request_fk" FOREIGN KEY ("tenant_id","branch_id","material_request_id") REFERENCES "inventory"."material_request"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."material_request_line" ADD CONSTRAINT "material_request_line_item_fk" FOREIGN KEY ("tenant_id","item_id") REFERENCES "inventory"."item_copy"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory"."material_request_line" ADD CONSTRAINT "material_request_line_variant_fk" FOREIGN KEY ("tenant_id","item_id","variant_id") REFERENCES "inventory"."item_variant_copy"("tenant_id","item_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "material_request_tenant_number_uidx" ON "inventory"."material_request" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "material_request_tenant_branch_state_needed_by_idx" ON "inventory"."material_request" USING btree ("tenant_id","branch_id","state","needed_by");