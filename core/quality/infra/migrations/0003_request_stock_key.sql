CREATE TABLE "quality"."inspection_request_stock_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"branch_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"stock_key_id" text NOT NULL,
	"handling_unit_code" text NOT NULL,
	"quantity_value" numeric(20, 6) NOT NULL,
	"quantity_unit" text NOT NULL,
	CONSTRAINT "inspection_request_stock_key_uk" UNIQUE("tenant_id","request_id","stock_key_id"),
	CONSTRAINT "inspection_request_stock_key_quantity_chk" CHECK ("quality"."inspection_request_stock_key"."quantity_value" > 0)
);
--> statement-breakpoint
ALTER TABLE "quality"."inspection_request_stock_key" ADD CONSTRAINT "inspection_request_stock_key_request_fk" FOREIGN KEY ("tenant_id","branch_id","request_id") REFERENCES "quality"."inspection_request"("tenant_id","branch_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inspection_request_stock_key_request_idx" ON "quality"."inspection_request_stock_key" USING btree ("tenant_id","request_id");