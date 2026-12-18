CREATE TABLE "iam"."floor_recent" (
	"device_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_signed_in_at" timestamp with time zone NOT NULL,
	CONSTRAINT "floor_recent_device_id_user_id_pk" PRIMARY KEY("device_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "iam"."floor_recent" ADD CONSTRAINT "floor_recent_device_id_floor_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "iam"."floor_device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iam"."floor_recent" ADD CONSTRAINT "floor_recent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "iam"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "floor_recent_device_last_idx" ON "iam"."floor_recent" USING btree ("device_id","last_signed_in_at");