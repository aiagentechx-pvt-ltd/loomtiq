CREATE TABLE "master_data"."party" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "party_tenant_id_uk" UNIQUE("tenant_id","id"),
	CONSTRAINT "party_code_len_chk" CHECK (char_length("master_data"."party"."code") between 1 and 40),
	CONSTRAINT "party_name_len_chk" CHECK (char_length(btrim("master_data"."party"."name")) between 1 and 200),
	CONSTRAINT "party_role_chk" CHECK ("master_data"."party"."role" in ('supplier'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "party_tenant_code_lower_uidx" ON "master_data"."party" USING btree ("tenant_id",lower("code"));