ALTER TABLE "inventory"."tracking_policy" ADD COLUMN "lot_tracked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory"."tracking_policy" ADD COLUMN "expiry_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory"."tracking_policy" ADD COLUMN "handling_unit_tracked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory"."tracking_policy" ADD CONSTRAINT "tracking_policy_expiry_needs_lot_chk" CHECK ("inventory"."tracking_policy"."expiry_required" = false or "inventory"."tracking_policy"."lot_tracked" = true);