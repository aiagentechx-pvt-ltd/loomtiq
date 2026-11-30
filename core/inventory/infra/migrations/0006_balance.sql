CREATE TABLE "inventory"."balance" (
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"stock_key_id" uuid NOT NULL,
	"stripe" integer DEFAULT 0 NOT NULL,
	"qty_base" numeric(20, 6) DEFAULT '0' NOT NULL,
	"reserved_base" numeric(20, 6) DEFAULT '0' NOT NULL,
	CONSTRAINT "balance_pk" PRIMARY KEY("tenant_id","stock_key_id","stripe"),
	CONSTRAINT "balance_stripe_chk" CHECK ("inventory"."balance"."stripe" >= 0),
	CONSTRAINT "balance_reserved_base_chk" CHECK ("inventory"."balance"."reserved_base" >= 0)
);
--> statement-breakpoint
ALTER TABLE "inventory"."balance" ADD CONSTRAINT "balance_stock_key_fk" FOREIGN KEY ("tenant_id","stock_key_id","branch_id") REFERENCES "inventory"."stock_key"("tenant_id","id","branch_id") ON DELETE restrict ON UPDATE no action;