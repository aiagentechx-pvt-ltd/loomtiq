ALTER TABLE "gate"."gate_visit" ADD COLUMN "driver_phone" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "container_ref" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "seal_ref" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "invoice_ref" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "delivery_note_ref" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "gross_weight_value" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "gross_weight_unit" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "invoice_gross_weight_value" numeric(20, 6);--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD COLUMN "invoice_gross_weight_unit" text;--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_gross_weight_pair_chk" CHECK (("gate"."gate_visit"."gross_weight_value" is null) = ("gate"."gate_visit"."gross_weight_unit" is null));--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_gross_weight_chk" CHECK ("gate"."gate_visit"."gross_weight_value" > 0);--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_gross_weight_unit_chk" CHECK ("gate"."gate_visit"."gross_weight_unit" ~ '^[A-Za-z0-9]{1,10}$');--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_invoice_gross_weight_pair_chk" CHECK (("gate"."gate_visit"."invoice_gross_weight_value" is null) = ("gate"."gate_visit"."invoice_gross_weight_unit" is null));--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_invoice_gross_weight_chk" CHECK ("gate"."gate_visit"."invoice_gross_weight_value" > 0);--> statement-breakpoint
ALTER TABLE "gate"."gate_visit" ADD CONSTRAINT "gate_visit_invoice_gross_weight_unit_chk" CHECK ("gate"."gate_visit"."invoice_gross_weight_unit" ~ '^[A-Za-z0-9]{1,10}$');